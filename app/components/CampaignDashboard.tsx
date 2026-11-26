// app/components/CampaignDashboard.tsx  (presentational — used by Admin and ASM/SAE)
import type { OverallStat, StoreStat } from '@/lib/campaign';

function pct(a: number, b: number) { return b ? Math.round((a / b) * 100) : 0; }

export function CampaignDashboard({ overall, stores }: { overall: OverallStat | null; stores: StoreStat[] }) {
  const assigned = overall?.assigned ?? stores.reduce((a, s) => a + s.assigned, 0);
  const called = overall?.called ?? stores.reduce((a, s) => a + s.called, 0);
  const connected = overall?.connected ?? stores.reduce((a, s) => a + s.connected, 0);
  const interested = overall?.interested ?? stores.reduce((a, s) => a + s.interested, 0);
  const attempts = overall?.total_attempts ?? stores.reduce((a, s) => a + s.total_attempts, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Numbers" value={assigned} />
        <Stat label="Called" value={`${called}`} sub={`${pct(called, assigned)}%`} />
        <Stat label="Connected" value={connected} />
        <Stat label="Interested" value={interested} />
        <Stat label="Total attempts" value={attempts} />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
            <tr>
              <th className="text-left px-4 py-2">Store</th>
              <th className="text-left px-4 py-2">ASM</th>
              <th className="text-right px-4 py-2">Numbers</th>
              <th className="text-right px-4 py-2">Called</th>
              <th className="text-right px-4 py-2">%</th>
              <th className="text-right px-4 py-2">Connected</th>
              <th className="text-right px-4 py-2">Interested</th>
              <th className="text-right px-4 py-2">Attempts</th>
              <th className="text-left px-4 py-2">Last activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {stores.sort((a, b) => pct(b.called, b.assigned) - pct(a.called, a.assigned)).map(s => (
              <tr key={s.store_code} className="hover:bg-slate-50">
                <td className="px-4 py-2 text-slate-800">{s.store_name || s.store_code}</td>
                <td className="px-4 py-2 text-slate-500">{s.asm_owner || '—'}</td>
                <td className="px-4 py-2 text-right">{s.assigned}</td>
                <td className="px-4 py-2 text-right">{s.called}</td>
                <td className="px-4 py-2 text-right font-medium">{pct(s.called, s.assigned)}%</td>
                <td className="px-4 py-2 text-right text-green-700">{s.connected}</td>
                <td className="px-4 py-2 text-right text-emerald-700">{s.interested}</td>
                <td className="px-4 py-2 text-right text-slate-500">{s.total_attempts}</td>
                <td className="px-4 py-2 text-slate-400 text-xs">{s.last_activity ? new Date(s.last_activity).toLocaleString('en-IN') : '—'}</td>
              </tr>
            ))}
            {stores.length === 0 && <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">No data yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-xl font-bold text-slate-900">{value}{sub && <span className="text-sm font-normal text-slate-400"> · {sub}</span>}</div>
    </div>
  );
}
