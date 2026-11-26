// app/sp/campaigns/[id]/CampaignCallList.tsx
'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Phone, Check } from 'lucide-react';
import { logCall, setOutcome, requestMore } from '../actions';
import { statusColor, type Contact, type CallStatus } from '@/lib/campaign';

const OUTCOMES: CallStatus[] = ['Connected', 'Interested', 'No answer', 'Not interested'];
const OUTCOME_TE: Record<string, string> = {
  Connected: 'మాట్లాడాను', Interested: 'ఆసక్తి ఉంది', 'No answer': 'ఎత్తలేదు', 'Not interested': 'వద్దు',
};

export function CampaignCallList({
  campaignId, contacts, unlocked, total,
}: { campaignId: number; contacts: Contact[]; unlocked: number; total: number }) {
  const router = useRouter();
  const [rows, setRows] = useState(contacts);
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');

  const calledCount = rows.filter(r => (r.call_count || 0) > 0).length;
  const allCalled = rows.length > 0 && calledCount === rows.length;
  const moreAvailable = unlocked < total;

  function call(c: Contact) {
    start(async () => {
      await logCall(c.id).catch(() => {});
      setRows(rs => rs.map(r => r.id === c.id
        ? { ...r, call_count: (r.call_count || 0) + 1, status: r.status === 'Pending' ? 'Called' : r.status }
        : r));
      // open dialer after logging
      window.location.href = `tel:${c.customer_phone}`;
    });
  }
  function outcome(c: Contact, s: CallStatus) {
    setRows(rs => rs.map(r => r.id === c.id ? { ...r, status: s } : r));
    setOutcome(c.id, s).catch(() => {});
  }
  function more() {
    setErr('');
    start(async () => {
      const res = await requestMore(campaignId);
      if (res.error) setErr(res.error);
      else router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="text-sm text-slate-500">
        {calledCount} / {rows.length} called · మొత్తం {total} లో {Math.min(unlocked, total)} unlocked
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
        {rows.map(c => {
          const done = (c.call_count || 0) > 0;
          return (
            <div key={c.id} className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 flex items-center gap-2">
                    {done && <Check size={15} className="text-green-600" />}
                    {c.customer_name || 'Customer'}
                  </div>
                  <div className="text-sm text-slate-500">{c.customer_phone}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs px-2 py-0.5 rounded-full ${statusColor[c.status] || ''}`}>{c.status}</span>
                  <button onClick={() => call(c)} disabled={pending}
                    className="flex items-center gap-1.5 bg-green-600 text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50">
                    <Phone size={15} /> Call
                  </button>
                </div>
              </div>
              {done && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {OUTCOMES.map(o => (
                    <button key={o} onClick={() => outcome(c, o)}
                      className={`text-xs px-2.5 py-1 rounded-full border ${c.status === o ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'}`}>
                      {OUTCOME_TE[o]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {rows.length === 0 && <div className="p-8 text-center text-slate-500">ఈ campaign కి numbers లేవు.</div>}
      </div>

      {err && <div className="bg-rose-50 border border-rose-200 text-rose-700 text-sm rounded-lg px-4 py-2">{err}</div>}

      {moreAvailable && (
        <button onClick={more} disabled={pending || !allCalled}
          className="w-full bg-red-600 text-white font-semibold py-3 rounded-xl hover:bg-red-700 disabled:opacity-50">
          {allCalled ? 'తర్వాతి 20 numbers · Request next 20' : 'మిగిలిన numbers కి call చేసి తర్వాతి 20 పొందండి'}
        </button>
      )}
      {!moreAvailable && allCalled && rows.length > 0 && (
        <div className="text-center text-sm text-green-700 font-medium">🎉 అన్ని numbers పూర్తయ్యాయి! Thank you!</div>
      )}
    </div>
  );
}
