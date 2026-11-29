// app/admin/campaigns/actions.ts
'use server';

import { after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { notifyStores } from '@/lib/push';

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

  // Push: when a campaign goes live, notify the stores that have contacts in it.
  if (active) {
    after(async () => {
      const admin = createAdminClient();
      const { data: rows } = await admin
        .from('campaign_contacts').select('store_code').eq('campaign_id', id);
      const codes = [...new Set((rows || []).map((r: { store_code: string }) => r.store_code))];
      const { data: camp } = await admin.from('campaigns').select('name').eq('id', id).single();
      await notifyStores(codes, {
        title: 'New calling campaign',
        body: `${camp?.name ?? 'A campaign'} is live. Open Mitra to start calling.`,
        path: '/sp/campaigns',
      });
    });
  }
  return { ok: true };
}

// rows: [{ store_name, customer_phone }]
// Resolves store_name -> stores.code; rows whose store name doesn't match are skipped.
export async function uploadContacts(campaignId: number, rows: { store_name: string; customer_phone: string }[]) {
  const supabase = await createClient();
  const user = await requireAdmin(supabase);
  if (!user) return { error: 'Admin only.' };

  const { data: stores } = await supabase.from('stores').select('code, name');
  const byName = new Map<string, string>();
  for (const s of stores || []) {
    if (s.name) byName.set(String(s.name).trim().toLowerCase(), s.code);
  }

  const clean: { campaign_id: number; store_code: string; customer_name: null; customer_phone: string; status: string }[] = [];
  const unmatched = new Set<string>();

  for (const r of rows || []) {
    const name = String(r.store_name || '').trim();
    const phone = String(r.customer_phone || '').replace(/[^\d+]/g, '');
    if (!name || !phone) continue;
    const code = byName.get(name.toLowerCase());
    if (!code) { unmatched.add(name); continue; }
    clean.push({ campaign_id: campaignId, store_code: code, customer_name: null, customer_phone: phone, status: 'Pending' });
  }

  if (!clean.length) {
    const hint = unmatched.size ? ` Unmatched store names: ${[...unmatched].slice(0, 5).join(', ')}${unmatched.size > 5 ? '…' : ''}` : '';
    return { error: `No valid rows (need a matching store_name and customer_phone).${hint}` };
  }

  let inserted = 0;
  const CH = 500;
  for (let i = 0; i < clean.length; i += CH) {
    const { error, count } = await supabase
      .from('campaign_contacts').insert(clean.slice(i, i + CH), { count: 'exact' });
    if (error) return { error: error.message, inserted };
    inserted += count || clean.slice(i, i + CH).length;
  }
  return { ok: true, inserted, unmatched: [...unmatched] };
}

// Edit an existing campaign's name and/or offer description.
export async function updateCampaign(id: number, name: string, description: string) {
  const supabase = await createClient();
  const user = await requireAdmin(supabase);
  if (!user) return { error: 'Admin only.' };
  const { error } = await supabase
    .from('campaigns')
    .update({ name: name.trim(), description: description.trim() })
    .eq('id', id);
  if (error) return { error: error.message };
  return { ok: true };
}