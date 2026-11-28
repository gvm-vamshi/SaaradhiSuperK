// app/admin/notify/page.tsx
import { Shell } from '@/app/components/Shell';
import { AdminTabs } from '../AdminTabs';
import { Bell } from 'lucide-react';
import { NotifyPanel } from './NotifyPanel';

export const dynamic = 'force-dynamic';

export default function AdminNotify() {
  return (
    <Shell title="Admin Dashboard" icon={<Bell size={20} />} accent="slate">
      <AdminTabs />
      <NotifyPanel />
    </Shell>
  );
}
