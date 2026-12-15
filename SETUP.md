# Push tracking — setup (web only, no new APK)

1. Supabase → SQL Editor: run `supabase/migrations/0008_push_tracking.sql`.
2. In the SaaradhiSuperK repo, replace/add:
   - `lib/push.ts`  (replace)
   - `app/components/NativeBridge.tsx`  (replace — also contains the sound/channel fix)
   - `app/api/push/opened/route.ts`  (new)
3. Commit → Vercel deploys.
4. Test: send a broadcast from Admin → Notify, tap it on the phone,
   then run query 3 in `QUERIES.sql` — you should see 1 notification, opens = 1.

Notes
- Only notifications sent AFTER this deploy are tracked.
- A tap is counted once per person per notification.
- Opening the app without tapping the notification is not counted as an open.
- Taps on notifications sent before this deploy have no log id and are ignored (they still deep-link).
- The tap is recorded only when the person's app version contains NativeBridge from this bundle;
  it ships via Vercel, so all installed apps get it the next time they open.
