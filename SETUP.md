# Ticket image attachments — setup

Lets SPs attach up to 3 photos (≤5 MB each, auto-compressed) when **raising a ticket**
and on **replies**. Agents/admins/ASM/SAE see them in the ticket view. Works inside the
Android app's WebView — **no APK rebuild needed**.

## 1. Supabase (once)
Run `supabase/migrations/0007_ticket_attachments.sql` in the SQL Editor. It creates:
- a **private** Storage bucket `ticket-attachments` + an upload policy (users write only to their own folder),
- the `ticket_attachments` table + RLS (visible to anyone who can see the ticket).

No env vars to add — it reuses the Supabase + `FIREBASE`/service-role setup already in place
(`lib/supabase/admin.ts` must exist, which it does from the push work).

## 2. Web code
Add / replace these in **SaaradhiSuperK** (drag the `app`, `lib`, `supabase` folders):

New files:
- `lib/ticket-upload.ts` — client compress + direct-to-Storage upload
- `lib/attachments.ts` — server: load attachments + sign URLs
- `app/components/ImagePicker.tsx` — the picker UI

Replacements:
- `app/components/TicketDetail.tsx` — shows images on the description + each message, and adds the picker to the reply box
- `app/sp/tickets/actions.ts` — `createTicket` and `postMessage` now accept image paths (and `createTicket` returns the new id instead of redirecting)
- `app/sp/tickets/new/NewTicketWizard.tsx` — picker on the describe step; uploads then navigates
- The six ticket detail pages (load attachments + pass to `TicketDetail`):
  `app/sp/tickets/[id]/page.tsx`, `app/agent/tickets/[id]/page.tsx`,
  `app/admin/[id]/page.tsx`, `app/admin/tickets/[id]/page.tsx`,
  `app/sae/tickets/[id]/page.tsx`, `app/asm/tickets/[id]/page.tsx`

Commit → Vercel redeploys. Because `createTicket` no longer redirects server-side, the
wizard now navigates on the client — make sure you take the **new** `NewTicketWizard.tsx`.

## 3. Test
1. Raise a ticket as an SP → on the last step, tap the photo box, pick 1–3 images → Submit.
2. Open the ticket → the photos show under the description. Agents see them too.
3. Reply with a photo (text optional) → it appears in that message bubble.
4. In the Android app: the picker opens the gallery; uploads work the same.

## Notes
- Images are compressed to ~1600 px / JPEG 0.7 in the browser before upload, so an 8 MB
  phone photo becomes a few hundred KB — good for patchy networks.
- The bucket is **private**; images are shown via 1-hour signed URLs minted server-side,
  so only people who can see the ticket can view them.
- Max 3 images per ticket and per reply, 5 MB each (tweak in `ImagePicker.tsx` / `0007` as needed).
- The bot still doesn't *read* images (you chose not to) — they're stored for the agent to see.
- Direct **camera capture** uses the gallery/file flow; if you later want a "take photo now"
  button in the app, that may need an Android camera permission (small native change).
