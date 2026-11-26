// lib/campaign.ts
export const CALL_STATUSES = ['Pending', 'Called', 'Connected', 'No answer', 'Interested', 'Not interested'] as const;
export type CallStatus = typeof CALL_STATUSES[number];

export type Campaign = {
  id: number; name: string; description: string | null; active: boolean; created_at: string;
};
export type Contact = {
  id: number; campaign_id: number; store_code: string;
  customer_name: string | null; customer_phone: string;
  status: CallStatus; call_count: number; last_called_at: string | null;
};
export type StoreStat = {
  campaign_id: number; store_code: string; store_name: string | null; asm_owner: string | null;
  assigned: number; called: number; connected: number; interested: number;
  no_answer: number; not_interested: number; total_attempts: number; last_activity: string | null;
};
export type OverallStat = {
  campaign_id: number; stores: number; assigned: number; called: number;
  connected: number; interested: number; total_attempts: number;
};

export const BATCH = 20;
export const statusColor: Record<string, string> = {
  Pending: 'bg-slate-100 text-slate-600',
  Called: 'bg-blue-100 text-blue-700',
  Connected: 'bg-green-100 text-green-700',
  'No answer': 'bg-amber-100 text-amber-700',
  Interested: 'bg-emerald-100 text-emerald-700',
  'Not interested': 'bg-rose-100 text-rose-700',
};
