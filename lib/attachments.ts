// lib/attachments.ts
// Server-side: load a ticket's attachments (RLS-scoped to the viewer) and mint
// short-lived signed URLs with the service role for display.
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const BUCKET = 'ticket-attachments';

export async function loadTicketAttachmentUrls(ticketId: number): Promise<{
  desc: string[];
  byMessage: Record<number, string[]>;
}> {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from('ticket_attachments')
    .select('message_id, path')
    .eq('ticket_id', ticketId)
    .order('created_at') as unknown as { data: { message_id: number | null; path: string }[] };

  const list = rows || [];
  const desc: string[] = [];
  const byMessage: Record<number, string[]> = {};
  if (!list.length) return { desc, byMessage };

  const admin = createAdminClient();
  const paths = list.map(r => r.path);
  const { data: signed } = await admin.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
  const urlByPath: Record<string, string> = {};
  for (const s of signed || []) {
    if (s && (s as any).path && (s as any).signedUrl) urlByPath[(s as any).path] = (s as any).signedUrl;
  }

  for (const r of list) {
    const url = urlByPath[r.path];
    if (!url) continue;
    if (r.message_id == null) desc.push(url);
    else (byMessage[r.message_id] = byMessage[r.message_id] || []).push(url);
  }
  return { desc, byMessage };
}
