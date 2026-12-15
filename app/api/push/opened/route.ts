// app/api/push/opened/route.ts
// Called by the app (NativeBridge) when a notification is tapped.
// Records one "open" per person per notification.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const { log_id } = await req.json().catch(() => ({}));
  if (!log_id || typeof log_id !== 'string' || !UUID.test(log_id)) {
    return NextResponse.json({ error: 'Bad log_id' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

  const { data: profile } = await supabase
    .from('profiles').select('store_code').eq('id', user.id).single();

  await createAdminClient().from('push_opens').upsert(
    { log_id, user_id: user.id, store_code: profile?.store_code ?? null },
    { onConflict: 'log_id,user_id', ignoreDuplicates: true }
  );
  return NextResponse.json({ ok: true });
}
