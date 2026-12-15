// lib/push.ts
// Server-side FCM sender using firebase-admin. Reads device tokens with the
// Supabase service role (bypasses RLS) and sends multicast pushes.
// Every send is logged to push_log; taps are logged to push_opens (see
// app/api/push/opened/route.ts).
//
// Env required (Vercel → Project → Settings → Environment Variables):
//   FIREBASE_SERVICE_ACCOUNT  = the full service-account JSON (one line), OR
//   FIREBASE_SERVICE_ACCOUNT_B64 = that JSON base64-encoded
import { getApps, initializeApp, cert, type App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { createAdminClient } from '@/lib/supabase/admin';

type Payload = { title: string; body: string; path?: string; kind?: string };
type Meta = { kind: string; storeCode?: string | null };

function serviceAccount() {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
  const raw = b64 ? Buffer.from(b64, 'base64').toString('utf8') : process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT(_B64) not set');
  return JSON.parse(raw);
}

let app: App | null = null;
function fcm() {
  if (!app) app = getApps()[0] ?? initializeApp({ credential: cert(serviceAccount()) });
  return getMessaging(app);
}

// Work out the notification type from its target screen when the caller
// doesn't say, so existing call sites need no changes.
function inferKind(p: Payload): string {
  if (p.kind) return p.kind;
  const path = p.path || '';
  if (path.startsWith('/sp/tickets')) return 'ticket_reply';
  if (path.startsWith('/sp/bulk'))    return 'bulk';
  if (path.startsWith('/sp/campaigns')) return 'campaign';
  return 'other';
}

// Core sender: logs, sends, records counts, prunes dead tokens.
async function sendToTokens(tokens: string[], p: Payload, meta: Meta) {
  if (!tokens.length) return { sent: 0 };

  // 1. Log the send first so we have an id to put in the notification.
  let logId: string | null = null;
  try {
    const { data } = await createAdminClient().from('push_log').insert({
      kind: meta.kind, title: p.title, body: p.body, path: p.path ?? null,
      store_code: meta.storeCode ?? null, targeted: tokens.length,
    }).select('id').single();
    logId = data?.id ?? null;
  } catch { /* never block a notification because logging failed */ }

  // 2. Send.
  const messaging = fcm();
  const data: Record<string, string> = {};
  if (p.path) data.path = p.path;
  if (logId) data.log_id = logId;

  const res = await messaging.sendEachForMulticast({
    tokens,
    notification: { title: p.title, body: p.body },
    data,
    android: { priority: 'high', notification: { sound: 'default', channelId: 'mitra_default' } },
  });

  // 3. Remove tokens FCM reports as permanently invalid.
  const dead: string[] = [];
  res.responses.forEach((r, i) => {
    const code = r.error?.code;
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-argument') {
      dead.push(tokens[i]);
    }
  });
  if (dead.length) {
    try { await createAdminClient().from('sp_push_tokens').delete().in('token', dead); } catch {}
  }

  // 4. Record the outcome.
  if (logId) {
    try {
      await createAdminClient().from('push_log')
        .update({ sent: res.successCount, failed: res.failureCount }).eq('id', logId);
    } catch {}
  }
  return { sent: res.successCount };
}

async function tokensForStores(storeCodes: string[]) {
  if (!storeCodes.length) return [];
  const { data } = await createAdminClient()
    .from('sp_push_tokens').select('token').in('store_code', storeCodes);
  return (data || []).map((r: { token: string }) => r.token);
}

/** Notify the store partner(s) of one store. */
export async function notifyStore(storeCode: string, p: Payload) {
  return sendToTokens(await tokensForStores([storeCode]), p, { kind: inferKind(p), storeCode });
}

/** Notify several stores at once. */
export async function notifyStores(storeCodes: string[], p: Payload) {
  return sendToTokens(await tokensForStores(storeCodes), p, { kind: inferKind(p) });
}

/** Broadcast to every registered device (admin broadcast). */
export async function notifyAll(p: Payload) {
  const { data } = await createAdminClient().from('sp_push_tokens').select('token');
  return sendToTokens((data || []).map((r: { token: string }) => r.token), p, { kind: p.kind || 'broadcast' });
}

/** Notify all stores that currently have the daily message enabled. */
export async function notifyDailyEnabledStores(p: Payload) {
  const { data } = await createAdminClient()
    .from('stores').select('code').eq('daily_message_enabled', true);
  const codes = (data || []).map((r: { code: string }) => r.code);
  return sendToTokens(await tokensForStores(codes), p, { kind: 'daily' });
}
