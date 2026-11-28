// app/api/push/daily/route.ts
// Called by Apps Script AFTER the daily message sync finishes, to notify all
// stores that have the daily message enabled. Secured by a shared secret so
// it can't be triggered publicly.
//
// Env required: PUSH_CRON_SECRET  (any long random string)
// Apps Script sends header:  x-push-secret: <same value>
import { NextResponse } from 'next/server';
import { notifyDailyEnabledStores } from '@/lib/push';

export async function POST(req: Request) {
  const secret = req.headers.get('x-push-secret');
  if (!secret || secret !== process.env.PUSH_CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const r = await notifyDailyEnabledStores({
      title: 'Your daily update is ready',
      body: 'Open Mitra to see today’s performance and action for your store.',
      path: '/sp',
    });
    return NextResponse.json({ ok: true, sent: r.sent });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
