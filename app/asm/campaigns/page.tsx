// app/asm/campaigns/page.tsx
// Scopes campaign stats to this ASM's stores (stores.asm_owner = full_name),
// the same way app/asm/daily/page.tsx scopes the daily messages.
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { Shell } from '@/app/components/Shell';
import { PhoneCall } from 'lucide-react';
import { CampaignDashboard } from '@/app/components/CampaignDashboard';
import type { Profile } from '@/lib/types';
import type { Campaign, StoreStat } from '@/lib/campaign';

export const dynamic = 'force-dynamic';

export default async function AsmCampaigns({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase
    .from('profiles').select('*').eq('id', user!.id).single() as unknown as { data: Profile };

  const { data: camps } = await supabase
    .from('campaigns').select('*').order('created_at', { ascending: false }) as unknown as { data: Campaign[] };
  const campaigns = camps || [];
  const selectedId = c ? parseInt(c, 10) : (campaigns.find(x => x.active)?.id ?? campaigns[0]?.id ?? null);

  let stores: StoreStat[] = [];
  if (selectedId) {
    const { data: s } = await supabase
      .from('campaign_store_stats').select('*')
      .eq('campaign_id', selectedId).order('store_name') as unknown as { data: StoreStat[] };
    // ASM sees only their own stores
    stores = (s || []).filter(r => r.asm_owner === profile.full_name);
  }

  return (
    <Shell title="Campaign Dashboard" subtitle={profile.full_name} icon={<PhoneCall size={20} />} accent="slate">
      <div className="space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          {campaigns.map(c2 => (
            <a key={c2.id} href={`?c=${c2.id}`}
              className={`text-sm px-3 py-1.5 rounded-lg border ${selectedId === c2.id ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'}`}>
              {c2.name}{c2.active ? ' ●' : ''}
            </a>
          ))}
        </div>
        {selectedId
          ? <CampaignDashboard overall={null} stores={stores} />
          : <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500">No campaigns.</div>}
        <Link href="/asm" className="text-sm text-slate-600 hover:text-slate-900 inline-block">← Back</Link>
      </div>
    </Shell>
  );
}
