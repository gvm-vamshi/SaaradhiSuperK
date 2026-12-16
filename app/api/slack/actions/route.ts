import { createClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import { notifyStore } from '@/lib/push';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const BOT_ID = '00000000-0000-0000-0000-000000000000';

export async function GET() {
  return new Response('slack actions route alive', { status: 200 });
}

function verifySlack(raw: string, ts: string | null, sig: string | null): boolean {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret) { console.error('SLACK: signing secret missing'); return false; }
  if (!ts || !sig) { console.error('SLACK: missing ts/sig headers'); return false; }
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) { console.error('SLACK: timestamp too old'); return false; }

  const expected = 'v0=' + crypto.createHmac('sha256', secret).update(`v0:${ts}:${raw}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length) { console.error('SLACK: sig length mismatch'); return false; }
  const ok = crypto.timingSafeEqual(a, b);
  if (!ok) console.error('SLACK: sig mismatch');
  return ok;
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

// ---- Bulk-order buttons (Approve / Reject / Mark added) ----
async function handleBulkAction(payload: any): Promise<Response> {
  const action = payload.actions?.[0];
  const id = Number(action?.value);
  const statusMap: Record<string, string> = {
    bulk_approve: 'Approved', bulk_reject: 'Rejected', bulk_added: 'Added',
  };
  const status = statusMap[action?.action_id];
  if (!status || !id) return new Response('', { status: 200 });

  const db = admin();
  const slackUserId: string = payload.user?.id ?? '';
  const { data: spoc } = await db
    .from('spoc_assignments').select('person_name')
    .eq('slack_user_id', slackUserId).limit(1).maybeSingle();
  const actorName = spoc?.person_name ?? payload.user?.name ?? payload.user?.username ?? 'Team';

  await db.from('bulk_orders')
    .update({ status, decided_at: new Date().toISOString(), note: 'Slack: ' + actorName })
    .eq('id', id);

  const { data: o } = await db.from('bulk_orders')
    .select('order_code, store_name, store_code, delivery_date, items, line_count, total_qty, status')
    .eq('id', id).single();

  const responseUrl: string = payload.response_url;
  if (responseUrl && o) {
    const itemLines = (o.items || []).map((it: any) => `• ${it.name}  ×  ${it.qty}`).join('\n');
    const emoji: Record<string, string> = { Approved: '🟦', Rejected: '🟥', Added: '🟩' };
    const blocks: any[] = [
      { type: 'header', text: { type: 'plain_text', text: `🧾 Bulk order — ${o.store_name}` } },
      { type: 'section', text: { type: 'mrkdwn', text:
        `*Order:* ${o.order_code}\n*Delivery date:* ${o.delivery_date}\n*Lines:* ${o.line_count}   *Total qty:* ${o.total_qty}` } },
      { type: 'section', text: { type: 'mrkdwn', text: `*Items:*\n${itemLines}` } },
    ];
    if (o.status === 'Approved') {
      blocks.push({
        type: 'actions', block_id: `bulk_${id}`,
        elements: [{
          type: 'button', action_id: 'bulk_added', style: 'primary',
          text: { type: 'plain_text', text: '📦 Mark added to cart' }, value: String(id),
        }],
      });
    }
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `${emoji[o.status] || ''} Status: *${o.status}* — by ${actorName}` }],
    });

    await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ replace_original: true, blocks }),
    });
  }

  // Push: notify the store partner of the Slack decision.
  if (o?.store_code) {
    after(async () => {
      await notifyStore(o.store_code, {
        title: `Bulk order ${status.toLowerCase()}`,
        body: `${o.order_code}: your bulk request is now ${status}.`,
        path: '/sp/bulk',
      });
    });
  }
  return new Response('', { status: 200 });
}

export async function POST(req: Request) {
  console.log('SLACK: POST received');

  const raw = await req.text();
  console.log('SLACK: body length', raw.length);

  if (!verifySlack(raw, req.headers.get('x-slack-request-timestamp'), req.headers.get('x-slack-signature'))) {
    console.error('SLACK: signature verification FAILED');
    return new Response('invalid signature', { status: 401 });
  }
  console.log('SLACK: signature OK');

  const params = new URLSearchParams(raw);
  const payloadStr = params.get('payload');
  if (!payloadStr) { console.log('SLACK: no payload param'); return new Response('', { status: 200 }); }

  const payload = JSON.parse(payloadStr);
  console.log('SLACK: type', payload.type);
  if (payload.type !== 'block_actions') return new Response('', { status: 200 });

  const action = payload.actions?.[0];
  if (!action) return new Response('', { status: 200 });

  // Bulk-order buttons go to their own handler.
  if (typeof action.action_id === 'string' && action.action_id.startsWith('bulk_')) {
    return handleBulkAction(payload);
  }

  const ticketId = Number(action.value);
  const actionId: string = action.action_id;
  const slackUserId: string = payload.user?.id ?? '';
  const responseUrl: string | undefined = payload.response_url;
  // ts of the ticket's parent message in the channel (used to thread replies)
  const parentTs: string | undefined = payload.container?.message_ts ?? payload.message?.ts;
  console.log('SLACK: action', actionId, 'ticket', ticketId, 'user', slackUserId);

  // Private message only the clicker sees (no channel noise).
  const whisper = async (text: string) => {
    if (!responseUrl) return;
    await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text }),
    }).catch(() => {});
  };

  let replyText = '';
  const stateValues = payload.state?.values ?? {};
  for (const blockId of Object.keys(stateValues)) {
    const el = stateValues[blockId]?.reply_text;
    if (el?.value) { replyText = String(el.value).trim(); break; }
  }

  const db = admin();

  const { data: spoc } = await db
    .from('spoc_assignments').select('person_name')
    .eq('slack_user_id', slackUserId).limit(1).maybeSingle();
  const actorName = spoc?.person_name ?? payload.user?.name ?? 'SPOC';

  const { data: ticket, error: tErr } = await db
    .from('tickets').select('id, ticket_code, first_response_at, status, slack_ts').eq('id', ticketId).single();

  if (tErr || !ticket) {
    console.error('SLACK: ticket lookup failed', tErr?.message);
    await whisper(`⚠️ Ticket not found (id ${ticketId}).`);
    return new Response('', { status: 200 });
  }

  // Link older tickets to their channel message the first time someone clicks on them.
  if (!ticket.slack_ts && parentTs) {
    await db.from('tickets').update({ slack_ts: parentTs }).eq('id', ticketId);
  }

  if (ticket.status === 'Resolved') {
    await db.rpc('slack_refresh', { p_ticket_id: ticketId });   // turn the card ✅ and remove buttons
    await whisper(`ℹ️ *${ticket.ticket_code}* is already resolved — nothing was sent.`);
    return new Response('', { status: 200 });
  }

  const needsReply = actionId === 'send_message' || actionId === 'send_and_resolve';

  if (needsReply && !replyText) {
    await whisper(`⚠️ Please type a reply before clicking that button on ${ticket.ticket_code}.`);
    return new Response('', { status: 200 });
  }

  if (needsReply) {
    const { error: msgErr } = await db.from('ticket_messages').insert({
      ticket_id: ticketId,
      sender_id: BOT_ID,
      sender_role: 'agent',
      body: replyText,
      source: 'slack',
    });
    if (msgErr) {
      console.error('SLACK: insert failed', msgErr.message);
      await whisper(`❌ Failed to send on ${ticket.ticket_code}: ${msgErr.message}`);
      return new Response('', { status: 200 });
    }

    // Thread note: what was sent and by whom.
    await db.rpc('slack_thread_note', {
      p_ticket_id: ticketId,
      p_text: `💬 *Reply sent by ${actorName}* (Slack)\n> ${replyText.slice(0, 1500).replace(/\n/g, '\n> ')}`,
    });

    // Push: notify the store partner that an agent replied from Slack.
    after(async () => {
      const { data: t } = await db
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

  // Status change. The database then edits the channel card in place
  // (✅ + buttons removed on resolve) and notes "Resolved by …" in the thread.
  const patch: Record<string, unknown> = {};
  if (actionId === 'send_and_resolve') {
    patch.status = 'Resolved';
    patch.resolved_at = new Date().toISOString();
    patch.resolved_by = actorName;
  } else {
    patch.status = 'In Progress';
  }
  if (!ticket.first_response_at) patch.first_response_at = new Date().toISOString();
  await db.from('tickets').update(patch).eq('id', ticketId);

  if (actionId === 'mark_in_progress' && ticket.status !== 'In Progress') {
    await db.rpc('slack_thread_note', { p_ticket_id: ticketId, p_text: `🔄 Marked *In Progress* by ${actorName}` });
  }

  console.log('SLACK: done');
  return new Response('', { status: 200 });
}
