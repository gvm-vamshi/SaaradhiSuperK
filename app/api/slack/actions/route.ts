import { createClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import { notifyStore } from '@/lib/push';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const BOT_ID = '00000000-0000-0000-0000-000000000000';

export async function GET() {
  return new Response('slack actions route alive', { status: 200 });
}

// Accepts clicks from either Slack app: the ticket app (SLACK_SIGNING_SECRET)
// and the bulk-order app (SLACK_SIGNING_SECRET_2).
function verifySlack(raw: string, ts: string | null, sig: string | null): boolean {
  const secrets = [process.env.SLACK_SIGNING_SECRET, process.env.SLACK_SIGNING_SECRET_2]
    .filter((x): x is string => !!x);
  if (!secrets.length) { console.error('SLACK: signing secret missing'); return false; }
  if (!ts || !sig) { console.error('SLACK: missing ts/sig headers'); return false; }
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) { console.error('SLACK: timestamp too old'); return false; }

  const b = Buffer.from(sig);
  for (const secret of secrets) {
    const expected = 'v0=' + crypto.createHmac('sha256', secret).update(`v0:${ts}:${raw}`).digest('hex');
    const a = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }
  console.error('SLACK: sig mismatch');
  return false;
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

// ---- Bulk-order buttons (Approve / Reject) ----
// One approval on Slack is final. Only the people named on the order can click:
//   Regular -> Vamshi, Suvigna, Ranganadh
//   Special (value > ₹10K AND a SKU > 10% of WH stock) -> Vineet, Udit
// The list is stamped on each order by the Apps Script (from the sheet's "Approvers" tab).
// Approved orders are written to the "Upload Data" sheet by the Apps Script within ~5 min.
const BULK_APPROVERS: Record<'Regular' | 'Special', { id: string; name: string }[]> = {
  Regular: [
    { id: 'U0A42SMMAP4', name: 'Vamshi' },
    { id: 'U08JNBQNVFB', name: 'Suvigna Shour' },
    { id: 'U0AM1CRDP9Q', name: 'Ranganadh Kollapureddi' },
  ],
  Special: [
    { id: 'U08TXDHQJ8M', name: 'Vineet Agrawal' },
    { id: 'U04BC3T9HDM', name: 'Udit Vashist' },
  ],
};

// For orders posted before approver lists were stamped on them.
function fallbackTier(items: any[]): 'Regular' | 'Special' {
  let value = 0, overStock = false;
  for (const it of items || []) {
    const qty = Number(it.qty) || 0;
    value += qty * (Number(it.sp) || 0);
    const stock = it.wh_stock === null || it.wh_stock === undefined ? null : Number(it.wh_stock);
    if (stock !== null && qty > 0.1 * stock) overStock = true;
  }
  return value > 10000 && overStock ? 'Special' : 'Regular';
}

async function handleBulkAction(payload: any): Promise<Response> {
  const action = payload.actions?.[0];
  const id = Number(action?.value);
  const actionId: string = action?.action_id ?? '';
  const slackUserId: string = payload.user?.id ?? '';
  const responseUrl: string | undefined = payload.response_url;

  const whisper = async (text: string) => {
    if (!responseUrl) return;
    await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text }),
    }).catch(() => {});
  };

  if (!id) return new Response('', { status: 200 });
  if (actionId === 'bulk_added') {
    await whisper('ℹ️ This step is automatic now: approved orders go to the Upload Data sheet on their own.');
    return new Response('', { status: 200 });
  }
  const status = actionId === 'bulk_approve' ? 'Approved' : actionId === 'bulk_reject' ? 'Rejected' : null;
  if (!status) return new Response('', { status: 200 });

  const db = admin();
  const { data: o } = await db.from('bulk_orders')
    .select('order_code, store_name, store_code, delivery_date, items, line_count, total_qty, status, approval_tier, approver_ids, approved_by')
    .eq('id', id).single();
  if (!o) { await whisper('⚠️ Bulk order not found.'); return new Response('', { status: 200 }); }

  if (o.status !== 'Pending') {
    await whisper(`ℹ️ *${o.order_code}* is already *${o.status}*${o.approved_by ? ' by ' + o.approved_by : ''}. Nothing changed.`);
    return new Response('', { status: 200 });
  }

  // Who may decide on this order
  const tier: 'Regular' | 'Special' = (o.approval_tier === 'Special' || o.approval_tier === 'Regular')
    ? o.approval_tier : fallbackTier(o.items);
  const allowed: string[] = (o.approver_ids && o.approver_ids.length)
    ? o.approver_ids : BULK_APPROVERS[tier].map(a => a.id);
  if (!allowed.includes(slackUserId)) {
    await whisper(`🔒 Only ${allowed.map(u => `<@${u}>`).join(', ')} can approve or reject *${o.order_code}* (${tier} approval).`);
    return new Response('', { status: 200 });
  }

  const known = [...BULK_APPROVERS.Regular, ...BULK_APPROVERS.Special].find(a => a.id === slackUserId);
  const actorName = known?.name ?? payload.user?.real_name ?? payload.user?.name ?? 'Approver';

  // Only a Pending order can be decided (stops two people deciding at the same moment).
  const { data: updated } = await db.from('bulk_orders')
    .update({ status, decided_at: new Date().toISOString(), approved_by: actorName, approved_by_slack: slackUserId, note: 'Slack: ' + actorName })
    .eq('id', id).eq('status', 'Pending')
    .select('id');
  if (!updated || !updated.length) {
    await whisper(`ℹ️ *${o.order_code}* was just decided by someone else. Nothing changed.`);
    return new Response('', { status: 200 });
  }

  // Keep the original message (value, stock, 30-day sales) and swap the buttons for the decision.
  if (responseUrl) {
    const original: any[] = Array.isArray(payload.message?.blocks) ? payload.message.blocks : [];
    let blocks = original.filter(b => b.type !== 'actions' && b.type !== 'context');
    if (!blocks.length) {
      const itemLines = (o.items || []).map((it: any) => `• ${it.name}  ×  ${it.qty}`).join('\n');
      blocks = [
        { type: 'header', text: { type: 'plain_text', text: `🧾 Bulk order — ${o.store_name}` } },
        { type: 'section', text: { type: 'mrkdwn', text:
          `*Order:* ${o.order_code}\n*Delivery date:* ${o.delivery_date}\n*Lines:* ${o.line_count}   *Total qty:* ${o.total_qty}` } },
        { type: 'section', text: { type: 'mrkdwn', text: `*Items:*\n${itemLines}` } },
      ];
    }
    const stamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: status === 'Approved'
        ? `✅ *Approved* by ${actorName} · ${stamp} — SKUs will be added to the Upload Data sheet within 5 minutes.`
        : `✖ *Rejected* by ${actorName} · ${stamp}` }],
    });
    await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ replace_original: true, text: `Bulk order ${o.order_code} ${status.toLowerCase()} by ${actorName}`, blocks }),
    }).catch(() => {});
  }

  // Push: notify the store partner of the decision.
  if (o.store_code) {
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
