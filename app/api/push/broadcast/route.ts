// app/api/push/broadcast/route.ts
// Admin-only manual broadcast to all registered store partners.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { notifyAll } from '@/lib/push';

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (me?.role !== 'admin') return NextResponse.json({ error: 'Admin only' }, { status: 403 });

  const { title, body, path } = await req.json().catch(() => ({}));
  if (!title || !body) return NextResponse.json({ error: 'title and body required' }, { status: 400 });

  try {
    const r = await notifyAll({ title, body, path });
    return NextResponse.json({ ok: true, sent: r.sent });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
