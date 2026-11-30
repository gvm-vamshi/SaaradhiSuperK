-- ============================================================
-- SuperK Mitra — Ticket image attachments
-- Run in Supabase SQL Editor after the earlier migrations.
-- Images are stored in a PRIVATE Storage bucket; the app views them
-- through short-lived signed URLs minted server-side.
-- ============================================================

-- 1) Private storage bucket --------------------------------------------------
insert into storage.buckets (id, name, public)
values ('ticket-attachments', 'ticket-attachments', false)
on conflict (id) do nothing;

-- Authenticated users may upload only into their OWN folder: <uid>/<file>
drop policy if exists "ticket att upload own" on storage.objects;
create policy "ticket att upload own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ticket-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- (No public read policy — all viewing is via server-signed URLs.)

-- 2) Attachment metadata -----------------------------------------------------
create table if not exists ticket_attachments (
  id          bigserial primary key,
  ticket_id   int  not null references tickets(id) on delete cascade,
  message_id  bigint    references ticket_messages(id) on delete cascade, -- null = attached to the ticket itself (description)
  path        text not null,            -- storage object path inside the bucket
  uploaded_by uuid,
  created_at  timestamptz default now()
);
create index if not exists ta_ticket_idx on ticket_attachments (ticket_id, message_id, created_at);

alter table ticket_attachments enable row level security;

-- Visible to anyone who can see the parent ticket (the subquery enforces tickets' own RLS).
drop policy if exists ta_select on ticket_attachments;
create policy ta_select on ticket_attachments
  for select to authenticated
  using (exists (select 1 from tickets t where t.id = ticket_id));

-- Insertable by someone who can see the ticket, recording themselves as uploader.
drop policy if exists ta_insert on ticket_attachments;
create policy ta_insert on ticket_attachments
  for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and exists (select 1 from tickets t where t.id = ticket_id)
  );
