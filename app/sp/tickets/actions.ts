'use server';

import { after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { notifyStore } from '@/lib/push';
import { generateBotReply } from '@/lib/gemini';
import { getSpocRouting } from '@/lib/spoc-routing';
import type { TicketStatus } from '@/lib/types';

// Record uploaded image paths against a ticket (or a specific message).
// Only accepts paths inside the uploader's own storage folder (<uid>/...).
async function insertAttachments(
  supabase: any, ticketId: number, messageId: number | null, userId: string, paths: string[]
) {
  const clean = (paths || []).filter(p => typeof p === 'string' && p.startsWith(userId + '/'));
  if (!clean.length) return;
  await supabase.from('ticket_attachments').insert(
    clean.map(p => ({ ticket_id: ticketId, message_id: messageId, path: p, uploaded_by: userId }))
  );
}

export async function createTicket(input: {
  category: string;
  sub_category: string;
  other_title: string | null;
  description: string;
}, attachmentPaths: string[] = []) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated.' };

  const { data: profile } = await supabase
    .from('profiles').select('store_code').eq('id', user.id).single();
  if (!profile?.store_code) return { error: 'No store assigned to this account.' };

  const { data: cat } = await supabase
    .from('categories')
    .select('default_priority')
    .eq('category', input.category)
    .eq('sub_category', input.sub_category)
    .maybeSingle();

  // Round-robin across routing-active agents
  const { data: agents } = await supabase
    .from('profiles')
    .select('id, full_name')
    .eq('role', 'agent')
    .eq('routing_active', true)
    .order('full_name');

  let assignedTo: string | null = null;
  if (agents && agents.length > 0) {
    const { data: state } = await supabase
      .from('routing_state').select('last_agent_ix').eq('id', 1).single();
    const nextIx = (((state?.last_agent_ix ?? 0) + 1) % agents.length);
    assignedTo = agents[nextIx].id;
    await supabase.from('routing_state').update({ last_agent_ix: nextIx }).eq('id', 1);
  }

  const { data: created, error } = await supabase
    .from('tickets')
    .insert({
      sp_id: user.id,
      store_code: profile.store_code,
      category: input.category,
      sub_category: input.sub_category,
      other_title: input.other_title,
      priority: cat?.default_priority ?? 'Medium',
      description: input.description,
      status: 'Open',
      assigned_to: assignedTo,
    })
    .select('id, ticket_code')
    .single();

  if (error) return { error: error.message };

  // Record any images attached at creation (on the ticket itself).
  if (attachmentPaths?.length) {
    await insertAttachments(supabase, created.id, null, user.id, attachmentPaths);
  }

  // Fire-and-forget: bot reply + Slack SPOC alert
  // We don't await this so the SP isn't blocked
  botReplyAndAlert(supabase, created.id, created.ticket_code, profile.store_code, input).catch(console.error);

  return { ok: true, id: created.id as number };
}

async function botReplyAndAlert(
  supabase: any,
  ticketId: number,
  ticketCode: string,
  storeCode: string,
  input: { category: string; sub_category: string; other_title: string | null; description: string }
) {
  // Get store info
  const { data: store } = await supabase
    .from('stores').select('name, phone').eq('code', storeCode).single();

  // Generate Gemini reply
  const botReply = await generateBotReply({
    category: input.category,
    sub_category: input.sub_category,
    other_title: input.other_title,
    description: input.description,
    store_name: store?.name || storeCode,
  });

  // Insert bot reply as agent message
  if (botReply) {
    await supabase.from('ticket_messages').insert({
      ticket_id: ticketId,
      sender_id: '00000000-0000-0000-0000-000000000000', // system/bot user
      sender_role: 'agent',
      body: botReply,
    });

    // Set first_response_at
    await supabase.from('tickets').update({
      first_response_at: new Date().toISOString(),
      status: 'In Progress',
    }).eq('id', ticketId);
  }

  // Get SPOC routing (this reads from DB so admin changes take effect immediately)
  const routing = await getSpocRouting(input.category, input.sub_category);

  // The Slack alert with SPOC tags is handled by pg_net trigger.
}

export async function postMessage(ticketId: number, body: string, attachmentPaths: string[] = []) {
  const hasImages = Array.isArray(attachmentPaths) && attachmentPaths.length > 0;
  if (!body.trim() && !hasImages) return { error: 'Message cannot be empty.' };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated.' };

  const { data: profile } = await supabase
    .from('profiles').select('role').eq('id', user.id).single();
  if (!profile) return { error: 'Profile not found.' };

  const senderRole = (profile.role === 'admin' || profile.role === 'asm') ? 'agent' : profile.role;

  const { data: msg, error } = await supabase.from('ticket_messages').insert({
    ticket_id: ticketId,
    sender_id: user.id,
    sender_role: senderRole,
    body: body.trim(),
  }).select('id').single();

  if (error) return { error: error.message };

  // Record any images attached to this reply.
  if (hasImages) {
    await insertAttachments(supabase, ticketId, msg.id, user.id, attachmentPaths);
  }

  // Push: notify the store partner when someone other than the SP replies.
  if (senderRole !== 'sp') {
    after(async () => {
      const dbAdmin = createAdminClient();
      const { data: t } = await dbAdmin
        .from('tickets').select('store_code, ticket_code').eq('id', ticketId).single();
      if (t?.store_code) {
        await notifyStore(t.store_code, {
          title: 'New reply on your ticket',
          body: `${t.ticket_code}: tap to view the response.`,
          path: `/sp/tickets/${ticketId}`,
        });
      }
    });
  }
  return { ok: true };
}

export async function updateTicketStatus(ticketId: number, status: TicketStatus) {
  const supabase = await createClient();

  const patch: Record<string, unknown> = { status };
  if (status === 'Resolved') patch.resolved_at = new Date().toISOString();
  if (status === 'In Progress') {
    const { data: t } = await supabase
      .from('tickets').select('first_response_at').eq('id', ticketId).single();
    if (!t?.first_response_at) patch.first_response_at = new Date().toISOString();
  }

  const { error } = await supabase.from('tickets').update(patch).eq('id', ticketId);
  if (error) return { error: error.message };
  return { ok: true };
}
