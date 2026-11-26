// app/admin/campaigns/page.tsx
import { createClient } from '@/lib/supabase/server';
import { Shell } from '@/app/components/Shell';
import { AdminTabs } from '../AdminTabs';
import { PhoneCall } from 'lucide-react';
import { CampaignAdminPanel } from './CampaignAdminPanel';
import { CampaignDashboard } from '@/app/components/CampaignDashboard';
import type { Campaign, OverallStat, StoreStat } from '@/lib/campaign';

export const dynamic = 'force-dynamic';

export default async function AdminCampaigns({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const supabase = await createClient();

  const { data: camps } = await supabase
    .from('campaigns').select('*').order('created_at', { ascending: false }) as unknown as { data: Campaign[] };
  const campaigns = camps || [];

  const selectedId = c ? parseInt(c, 10) : (campaigns.find(x => x.active)?.id ?? campaigns[0]?.id ?? null);

  let overall: OverallStat | null = null;
  let stores: StoreStat[] = [];
  if (selectedId) {
    const { data: o } = await supabase.from('campaign_overall_stats').select('*').eq('campaign_id', selectedId).maybeSingle() as unknown as { data: OverallStat | null };
    overall = o;
    const { data: s } = await supabase.from('campaign_store_stats').select('*').eq('campaign_id', selectedId).order('store_name') as unknown as { data: StoreStat[] };
    stores = s || [];
  }

  return (
    <Shell title="Admin Dashboard" icon={<PhoneCall size={20} />} accent="slate">
      <AdminTabs />
      <div className="space-y-4">
        <CampaignAdminPanel campaigns={campaigns} selectedId={selectedId} />
        {selectedId && <CampaignDashboard overall={overall} stores={stores} />}
      </div>
    </Shell>
  );
}
