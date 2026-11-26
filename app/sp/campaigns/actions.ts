// app/sp/campaigns/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';
import { BATCH, type CallStatus } from '@/lib/campaign';

// Log a tap-to-call (= call attempted) and advance the contact.
export async function logCall(contactId: number) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated.' };

  const { data: c } = await supabase
    .from('campaign_contacts')
    .select('id, campaign_id, store_code, customer_phone, call_count, status')
    .eq('id', contactId).single();
  if (!c) return { error: 'Contact not found.' };

  await supabase.from('campaign_call_logs').insert({
    contact_id: c.id, campaign_id: c.campaign_id, store_code: c.store_code,
    sp_id: user.id, phone: c.customer_phone,
  });

  await supabase.from('campaign_contacts').update({
    call_count: (c.call_count || 0) + 1,
    status: c.status === 'Pending' ? 'Called' : c.status,
    last_called_at: new Date().toISOString(),
  }).eq('id', c.id);

  return { ok: true };
}

// SP marks the outcome after a call.
export async function setOutcome(contactId: number, status: CallStatus) {
  const supabase = await createClient();
  const { error } = await supabase
    .from('campaign_contacts').update({ status }).eq('id', contactId);
  if (error) return { error: error.message };
  return { ok: true };
}

// Reveal the next 20 — only if every currently-unlocked contact has been called.
export async function requestMore(campaignId: number) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated.' };

  const { data: profile } = await supabase.from('profiles').select('store_code').eq('id', user.id).single();
  const store = profile?.store_code;
  if (!store) return { error: 'No store.' };

  const { data: prog } = await supabase
    .from('campaign_store_progress').select('unlocked')
    .eq('campaign_id', campaignId).eq('store_code', store).maybeSingle();
  const unlocked = prog?.unlocked ?? BATCH;

  // The first `unlocked` contacts (by id). All must be called before unlocking more.
  const { data: visible } = await supabase
    .from('campaign_contacts').select('id, call_count')
    .eq('campaign_id', campaignId).eq('store_code', store)
    .order('id', { ascending: true }).limit(unlocked);
  const allCalled = (visible || []).length > 0 && (visible || []).every(v => (v.call_count || 0) > 0);
  if (!allCalled) return { error: 'Finish calling the current 20 first.' };

  const { count: total } = await supabase
    .from('campaign_contacts').select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaignId).eq('store_code', store);
  const next = Math.min(unlocked + BATCH, total || unlocked);

  await supabase.from('campaign_store_progress')
    .upsert({ campaign_id: campaignId, store_code: store, unlocked: next, updated_at: new Date().toISOString() });

  return { ok: true, unlocked: next };
}
