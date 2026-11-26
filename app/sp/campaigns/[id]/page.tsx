// app/sp/campaigns/[id]/page.tsx
import { createClient } from '@/lib/supabase/server';
import { Shell } from '@/app/components/Shell';
import { PhoneCall } from 'lucide-react';
import { BATCH, type Campaign, type Contact } from '@/lib/campaign';
import { CampaignCallList } from './CampaignCallList';
import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function SpCampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaignId = parseInt(id, 10);
  if (isNaN(campaignId)) notFound();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('store_code').eq('id', user!.id).single();
  const store = profile?.store_code ?? '';

  const { data: campaign } = await supabase
    .from('campaigns').select('*').eq('id', campaignId).single() as unknown as { data: Campaign | null };
  if (!campaign) notFound();

  const { data: prog } = await supabase
    .from('campaign_store_progress').select('unlocked')
    .eq('campaign_id', campaignId).eq('store_code', store).maybeSingle();
  const unlocked = prog?.unlocked ?? BATCH;

  const { data: contactsRaw } = await supabase
    .from('campaign_contacts')
    .select('id, campaign_id, store_code, customer_name, customer_phone, status, call_count, last_called_at')
    .eq('campaign_id', campaignId).eq('store_code', store)
    .order('id', { ascending: true }).limit(unlocked) as unknown as { data: Contact[] };
  const contacts = contactsRaw || [];

  const { count: total } = await supabase
    .from('campaign_contacts').select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaignId).eq('store_code', store);

  return (
    <Shell title={campaign.name} icon={<PhoneCall size={20} />} accent="red">
      {campaign.description && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 mb-4 text-sm text-red-800">
          {campaign.description}
        </div>
      )}
      <CampaignCallList
        campaignId={campaignId}
        contacts={contacts}
        unlocked={unlocked}
        total={total || contacts.length}
      />
    </Shell>
  );
}
