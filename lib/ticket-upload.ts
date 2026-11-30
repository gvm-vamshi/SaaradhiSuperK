// lib/ticket-upload.ts
// Client-side: compress images and upload them directly to Supabase Storage
// (bypasses the Server Action body limit). Returns the stored object paths.
import { createClient } from '@/lib/supabase/client';

const BUCKET = 'ticket-attachments';
const MAX_DIM = 1600; // longest edge after resize

async function compress(file: File): Promise<Blob> {
  // Fall back to the original if the browser can't decode it.
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  let w = bitmap.width, h = bitmap.height;
  const scale = Math.min(1, MAX_DIM / Math.max(w, h));
  w = Math.round(w * scale); h = Math.round(h * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob: Blob | null = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.7));
  return blob || file;
}

/** Compress + upload each image; returns the storage paths to record on the ticket/message. */
export async function uploadTicketImages(files: File[]): Promise<string[]> {
  if (!files || !files.length) return [];
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const paths: string[] = [];
  for (const f of files) {
    const blob = await compress(f);
    const path = `${user.id}/${crypto.randomUUID()}.jpg`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
    paths.push(path);
  }
  return paths;
}
