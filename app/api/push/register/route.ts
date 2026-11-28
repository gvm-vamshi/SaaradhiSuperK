// app/api/push/register/route.ts
// Called by the app (NativeBridge) after it gets an FCM token.
// Associates the token with the logged-in user + their store.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: Request) {
  const { token, platform } = await req.json().catch(() => ({}));
  if (!token) return NextResponse.json({ error: 'No token' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });

  const { data: profile } = await supabase
    .from('profiles').select('role, store_code').eq('id', user.id).single();

  const { error } = await supabase.from('sp_push_tokens').upsert({
    token,
    user_id: user.id,
    store_code: profile?.store_code ?? null,
    role: profile?.role ?? null,
    platform: platform || 'android',
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
