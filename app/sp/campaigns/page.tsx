// app/sp/campaigns/page.tsx
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { Shell } from '@/app/components/Shell';
import { PhoneCall, ChevronRight } from 'lucide-react';
import type { Campaign } from '@/lib/campaign';

export const dynamic = 'force-dynamic';

export default async function SpCampaigns() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('store_code').eq('id', user!.id).single();

  const { data: camps } = await supabase
    .from('campaigns').select('*').eq('active', true).order('created_at', { ascending: false }) as unknown as { data: Campaign[] };
  const campaigns = camps || [];

  // progress counts for this store per campaign
  const cards = await Promise.all(campaigns.map(async (c) => {
    const { count: assigned } = await supabase
      .from('campaign_contacts').select('id', { count: 'exact', head: true })
      .eq('campaign_id', c.id).eq('store_code', profile?.store_code ?? '');
    const { count: called } = await supabase
      .from('campaign_contacts').select('id', { count: 'exact', head: true })
      .eq('campaign_id', c.id).eq('store_code', profile?.store_code ?? '').gt('call_count', 0);
    return { c, assigned: assigned || 0, called: called || 0 };
  }));

  const live = cards.filter(x => x.assigned > 0);

  return (
    <Shell title="Campaigns" icon={<PhoneCall size={20} />} accent="red">
      {live.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
          No active campaign for your store right now.
        </div>
      ) : (
        <div className="space-y-3">
          {live.map(({ c, assigned, called }) => {
            const allDone = called >= assigned;
            return (
              <Link key={c.id} href={`/sp/campaigns/${c.id}`}
                className="block bg-white rounded-2xl border border-slate-200 p-5 hover:bg-slate-50">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-900">{c.name}</div>
                    {c.description && <div className="text-sm text-slate-500 mt-0.5">{c.description}</div>}
                    <div className={`text-sm mt-2 font-medium ${allDone ? 'text-green-600' : 'text-red-600'}`}>
                      {called} / {assigned} called{allDone ? ' · Done' : ''}
                    </div>
                  </div>
                  <ChevronRight className="text-slate-400" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
