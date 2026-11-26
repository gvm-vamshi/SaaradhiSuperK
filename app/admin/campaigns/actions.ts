// app/admin/campaigns/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';

async function requireAdmin(supabase: any) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  return me?.role === 'admin' ? user : null;
}

export async function createCampaign(name: string, description: string) {
  const supabase = await createClient();
  const user = await requireAdmin(supabase);
  if (!user) return { error: 'Admin only.' };
  const { data, error } = await supabase
    .from('campaigns').insert({ name, description, active: false, created_by: user.id })
    .select('id').single();
  if (error) return { error: error.message };
  return { ok: true, id: data.id };
}

// Only one active campaign at a time.
export async function setCampaignActive(id: number, active: boolean) {
  const supabase = await createClient();
  const user = await requireAdmin(supabase);
  if (!user) return { error: 'Admin only.' };
  if (active) await supabase.from('campaigns').update({ active: false }).neq('id', id);
  const { error } = await supabase.from('campaigns').update({ active }).eq('id', id);
  if (error) return { error: error.message };
  return { ok: true };
}

// rows: [{ store_code, customer_name, customer_phone }]
export async function uploadContacts(campaignId: number, rows: { store_code: string; customer_name: string; customer_phone: string }[]) {
  const supabase = await createClient();
  const user = await requireAdmin(supabase);
  if (!user) return { error: 'Admin only.' };

  const clean = (rows || [])
    .map(r => ({
      campaign_id: campaignId,
      store_code: String(r.store_code || '').trim(),
      customer_name: String(r.customer_name || '').trim() || null,
      customer_phone: String(r.customer_phone || '').replace(/[^\d+]/g, ''),
      status: 'Pending',
    }))
    .filter(r => r.store_code && r.customer_phone);
  if (!clean.length) return { error: 'No valid rows (need store_code and customer_phone).' };

  let inserted = 0;
  const CH = 500;
  for (let i = 0; i < clean.length; i += CH) {
    const { error, count } = await supabase
      .from('campaign_contacts').insert(clean.slice(i, i + CH), { count: 'exact' });
    if (error) return { error: error.message, inserted };
    inserted += count || clean.slice(i, i + CH).length;
  }
  return { ok: true, inserted };
}
