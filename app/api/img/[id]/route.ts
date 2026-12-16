// app/api/img/[id]/route.ts
// Serves a ticket photo to Slack (and anyone holding the signed link).
// The link is /api/img/<attachment id>?s=<HMAC-SHA256(id, MITRA_IMG_SECRET)>,
// generated in Supabase (slack.img_url). The storage bucket itself stays private.
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const notFound = () => new Response('Not found', { status: 404 });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sig = new URL(req.url).searchParams.get('s') || '';
  const secret = process.env.MITRA_IMG_SECRET;
  if (!secret || !/^\d+$/.test(id) || !/^[0-9a-f]{64}$/.test(sig)) return notFound();

  const expected = crypto.createHmac('sha256', secret).update(id).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return notFound();

  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );

  const { data: att } = await db.from('ticket_attachments').select('path').eq('id', Number(id)).maybeSingle();
  if (!att?.path) return notFound();

  const { data: file, error } = await db.storage.from('ticket-attachments').download(att.path);
  if (error || !file) return notFound();

  return new Response(await file.arrayBuffer(), {
    status: 200,
    headers: {
      'Content-Type': file.type || 'image/jpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
