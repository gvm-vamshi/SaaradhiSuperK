// app/admin/campaigns/CampaignAdminPanel.tsx
'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Upload, Power } from 'lucide-react';
import { createCampaign, setCampaignActive, uploadContacts } from './actions';
import type { Campaign } from '@/lib/campaign';

// CSV format: store_name, customer_phone  (header row required).
// Phone is taken as the LAST column, so store names containing commas still parse.
function parseCSV(text: string): { store_name: string; customer_phone: string }[] {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const out: { store_name: string; customer_phone: string }[] = [];
  // Skip the header row (line 0).
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 2) continue;
    const phone = (cols[cols.length - 1] || '').trim();
    const store_name = cols.slice(0, cols.length - 1).join(',').trim();
    out.push({ store_name, customer_phone: phone });
  }
  return out;
}

export function CampaignAdminPanel({ campaigns, selectedId }: { campaigns: Campaign[]; selectedId: number | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [msg, setMsg] = useState('');

  function create() {
    if (!name.trim()) return;
    start(async () => {
      const r = await createCampaign(name.trim(), desc.trim());
      if (r.error) setMsg(r.error);
      else { setName(''); setDesc(''); setMsg('Campaign created.'); router.refresh(); }
    });
  }
  function toggle(c: Campaign) {
    start(async () => { await setCampaignActive(c.id, !c.active); router.refresh(); });
  }
  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedId) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rows = parseCSV(String(reader.result || ''));
      if (!rows.length) { setMsg('CSV empty or no rows.'); return; }
      start(async () => {
        const r = await uploadContacts(selectedId, rows);
        if (r.error) {
          setMsg(`Error: ${r.error}`);
        } else {
          const skipped = r.unmatched && r.unmatched.length
            ? ` Skipped ${r.unmatched.length} unmatched store name(s): ${r.unmatched.slice(0, 3).join(', ')}${r.unmatched.length > 3 ? '…' : ''}`
            : '';
          setMsg(`Uploaded ${r.inserted} contacts.${skipped}`);
        }
        router.refresh();
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
      {/* Create */}
      <div>
        <div className="font-semibold text-slate-800 mb-2">Create campaign</div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Campaign name"
            className="flex-1 px-3 py-2 border border-slate-200 rounded-lg text-sm" />
          <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Offer details (shown to SP)"
            className="flex-[2] px-3 py-2 border border-slate-200 rounded-lg text-sm" />
          <button onClick={create} disabled={pending}
            className="flex items-center gap-1 bg-slate-800 text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-slate-900 disabled:opacity-50">
            <Plus size={15} /> Create
          </button>
        </div>
      </div>

      {/* Campaign list + activate + upload */}
      <div className="divide-y divide-slate-100">
        {campaigns.map(c => (
          <div key={c.id} className="py-2 flex items-center justify-between gap-3 flex-wrap">
            <a href={`?c=${c.id}`} className={`text-sm ${selectedId === c.id ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
              {c.name} {c.active && <span className="text-xs text-green-600">● active</span>}
            </a>
            <div className="flex items-center gap-2">
              {selectedId === c.id && (
                <label className="flex items-center gap-1 bg-emerald-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-emerald-700 cursor-pointer">
                  <Upload size={13} /> Upload CSV
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
                </label>
              )}
              <button onClick={() => toggle(c)} disabled={pending}
                className={`flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg ${c.active ? 'bg-rose-100 text-rose-700' : 'bg-green-100 text-green-700'}`}>
                <Power size={13} /> {c.active ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </div>
        ))}
        {campaigns.length === 0 && <div className="py-3 text-sm text-slate-400">No campaigns yet.</div>}
      </div>

      <div className="text-xs text-slate-400">CSV columns: <b>store_name, customer_phone</b> (include a header row). Store name must match a store exactly. Select a campaign (above) before uploading.</div>
      {msg && <div className="text-sm text-slate-600">{msg}</div>}
    </div>
  );
}
