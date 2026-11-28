'use client';

import { useState, useTransition } from 'react';
import { Send } from 'lucide-react';

export function NotifyPanel() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [path, setPath] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();

  function send() {
    if (!title.trim() || !body.trim()) { setMsg('Title and message are required.'); return; }
    setMsg('');
    start(async () => {
      try {
        const r = await fetch('/api/push/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title.trim(), body: body.trim(), path: path.trim() || undefined }),
        });
        const j = await r.json();
        setMsg(j.error ? `Error: ${j.error}` : `Sent to ${j.sent} device(s).`);
        if (!j.error) { setTitle(''); setBody(''); setPath(''); }
      } catch (e) {
        setMsg(`Error: ${(e as Error).message}`);
      }
    });
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 max-w-xl">
      <div className="font-semibold text-slate-800">Broadcast a notification to all store partners</div>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title (e.g. New offer live!)"
        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm" />
      <textarea value={body} onChange={e => setBody(e.target.value)} placeholder="Message" rows={3}
        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm" />
      <input value={path} onChange={e => setPath(e.target.value)} placeholder="Open path (optional, e.g. /sp/campaigns)"
        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm" />
      <button onClick={send} disabled={pending}
        className="flex items-center gap-2 bg-slate-800 text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-slate-900 disabled:opacity-50">
        <Send size={15} /> {pending ? 'Sending…' : 'Send to all'}
      </button>
      {msg && <div className="text-sm text-slate-600">{msg}</div>}
      <div className="text-xs text-slate-400">Only devices with the app installed and notifications allowed will receive it.</div>
    </div>
  );
}
