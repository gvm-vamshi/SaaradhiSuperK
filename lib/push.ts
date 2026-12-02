// lib/push.ts
// Server-side FCM sender using firebase-admin. Reads device tokens with the
// Supabase service role (bypasses RLS) and sends multicast pushes.
//
// Env required (Vercel → Project → Settings → Environment Variables):
//   FIREBASE_SERVICE_ACCOUNT  = the full service-account JSON (one line), OR
//   FIREBASE_SERVICE_ACCOUNT_B64 = that JSON base64-encoded (use if the raw
//                                  JSON is awkward to paste with newlines)
import { getApps, initializeApp, cert, type App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { createAdminClient } from '@/lib/supabase/admin';

type Payload = { title: string; body: string; path?: string };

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

// Core sender: takes a list of tokens, sends, and prunes dead tokens.
async function sendToTokens(tokens: string[], p: Payload) {
  if (!tokens.length) return { sent: 0 };
  const messaging = fcm();
  const res = await messaging.sendEachForMulticast({
    tokens,
    notification: { title: p.title, body: p.body },
    data: p.path ? { path: p.path } : {},
          android: { priority: 'high', notification: { sound: 'default', channelId: 'mitra_default' } },
  });

  // Remove tokens FCM reports as permanently invalid.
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
  return sendToTokens(await tokensForStores([storeCode]), p);
}

/** Notify several stores at once. */
export async function notifyStores(storeCodes: string[], p: Payload) {
  return sendToTokens(await tokensForStores(storeCodes), p);
}

/** Broadcast to every registered device (admin broadcast). */
export async function notifyAll(p: Payload) {
  const { data } = await createAdminClient().from('sp_push_tokens').select('token');
  return sendToTokens((data || []).map((r: { token: string }) => r.token), p);
}

/** Notify all stores that currently have the daily message enabled. */
export async function notifyDailyEnabledStores(p: Payload) {
  const { data } = await createAdminClient()
    .from('stores').select('code').eq('daily_message_enabled', true);
  const codes = (data || []).map((r: { code: string }) => r.code);
  return notifyStores(codes, p);
}
