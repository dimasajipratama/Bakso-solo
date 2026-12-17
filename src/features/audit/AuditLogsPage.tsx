import { useQuery } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatDateTime } from '@/lib/format';
import { Card, EmptyState, PageHeader } from '@/components/ui';

export function AuditLogsPage() {
  const { businessId } = useAuth();

  const { data: logs, isLoading } = useQuery({
    queryKey: ['audit-logs', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*, profiles:actor_id(full_name)')
        .eq('business_id', businessId!)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Audit Log"
        description="Catatan aktivitas sistem (append-only)"
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">Waktu</th>
                <th className="px-4 py-2.5">Aktor</th>
                <th className="px-4 py-2.5">Aksi</th>
                <th className="px-4 py-2.5">Entitas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat audit log...
                  </td>
                </tr>
              ) : (logs ?? []).length === 0 ? (
                <tr>
                  <td colSpan={4}>
                    <EmptyState
                      icon={ShieldAlert}
                      title="Belum ada log aktivitas"
                      description="Seluruh perubahan penting akan tercatat secara otomatis."
                    />
                  </td>
                </tr>
              ) : (
                logs?.map((log) => (
                  <tr key={log.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                    <td className="px-4 py-2.5 text-xs text-[#96918A] tabular-nums">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[#242424]">
                      {log.profiles?.full_name ?? 'System'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#A74738]">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5 text-[#77736D]">{log.entity_type}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
