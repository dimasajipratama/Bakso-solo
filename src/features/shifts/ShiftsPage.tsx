import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR, formatDateTime } from '@/lib/format';
import type { CashSession } from '@/types/database';
import { Badge, Button, Card, EmptyState, PageHeader } from '@/components/ui';

export function ShiftsPage() {
  const { businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [openingCash, setOpeningCash] = useState('0');
  const [physicalCount, setPhysicalCount] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: sessions, isLoading } = useQuery({
    queryKey: ['cash-sessions', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cash_sessions')
        .select('*, profiles:pic_user_id(full_name)')
        .eq('business_id', businessId!)
        .order('opened_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      return data as CashSession[];
    },
  });

  const activeShift = sessions?.find((s) => s.status === 'open');
  const todayJakarta = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
  const isPreviousDayShiftOpen =
    !!activeShift?.operational_date && activeShift.operational_date < todayJakarta;

  const openMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('open_shift_atomic', {
        p_business_id: businessId,
        p_opening_cash: Number(openingCash),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['cash-sessions'] });
    },
    onError: (err) => setErrorMsg((err as Error).message),
  });

  const closeMutation = useMutation({
    mutationFn: async () => {
      if (!activeShift) return;
      const { error } = await supabase.rpc('close_shift_atomic', {
        p_business_id: businessId,
        p_session_id: activeShift.id,
        p_physical_cash_count: Number(physicalCount),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setErrorMsg(null);
      setPhysicalCount('');
      queryClient.invalidateQueries({ queryKey: ['cash-sessions'] });
    },
    onError: (err) => setErrorMsg((err as Error).message),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Shift & Manajemen Kas"
        description="Buka/tutup shift kasir dan rekonsiliasi kas fisik"
      />

      {errorMsg && (
        <div className="rounded-lg border border-[#F3D0D0] bg-[#FDF1F1] px-4 py-3 text-[13px] text-[#A32D2C]">
          {errorMsg}
        </div>
      )}

      {!activeShift && hasPermission('shifts.open') && (
        <Card className="max-w-md space-y-3.5 p-4">
          <div>
            <h2 className="text-[14px] font-semibold text-[#242424]">Buka Shift Baru</h2>
            <p className="text-xs text-[#77736D]">
              Masukkan saldo kas awal laci sebelum memulai transaksi
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#242424]">Kas Awal (IDR)</label>
            <input
              type="number"
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] tabular-nums focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <Button onClick={() => openMutation.mutate()} disabled={openMutation.isPending}>
            {openMutation.isPending ? 'Membuka...' : 'Buka Shift'}
          </Button>
        </Card>
      )}

      {activeShift && (
        <Card className="max-w-md space-y-3.5 border-[#CCE5D7] bg-[#EEF7F2]/40 p-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14px] font-semibold text-[#242424]">Shift Aktif Bersama</h2>
              <p className="text-xs text-[#77736D]">
                Shift dibuka oleh {activeShift.profiles?.full_name ?? 'Kasir'},{' '}
                {formatDateTime(activeShift.opened_at)}
              </p>
              <p className="mt-1 text-xs text-[#77736D] tabular-nums">
                Kas Awal: {formatIDR(activeShift.opening_cash)} · Kas Diharapkan:{' '}
                {formatIDR(activeShift.expected_cash)}
              </p>
            </div>
            <Badge variant="success">Aktif</Badge>
          </div>
          {isPreviousDayShiftOpen && (
            <div className="rounded-md border border-[#E9D8A6] bg-[#FFFBEB] px-3 py-2 text-xs text-[#8A5A00]">
              Shift tanggal {activeShift.operational_date} masih aktif. Tutup shift ini terlebih
              dahulu sebelum membuka shift hari ini.
            </div>
          )}
          {hasPermission('shifts.close') && (
            <>
              <div>
                <label className="block text-xs font-medium text-[#242424]">
                  Hitung Kas Fisik Akhir (IDR)
                </label>
                <input
                  type="number"
                  value={physicalCount}
                  onChange={(e) => setPhysicalCount(e.target.value)}
                  placeholder="Masukkan jumlah uang fisik di laci"
                  className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] tabular-nums focus:border-[#A74738] focus:outline-none"
                />
              </div>
              <Button
                variant="danger"
                onClick={() => closeMutation.mutate()}
                disabled={closeMutation.isPending || !physicalCount}
              >
                {closeMutation.isPending ? 'Menutup...' : 'Tutup Shift'}
              </Button>
            </>
          )}
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">PIC</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Kas Awal</th>
                <th className="px-4 py-2.5 text-right">Kas Fisik</th>
                <th className="px-4 py-2.5 text-right">Selisih</th>
                <th className="px-4 py-2.5 text-right">Dibuka</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat riwayat shift...
                  </td>
                </tr>
              ) : (sessions ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={Clock}
                      title="Belum ada riwayat shift"
                      description="Riwayat buka dan tutup shift kasir akan tampil di sini."
                    />
                  </td>
                </tr>
              ) : (
                sessions?.map((s) => (
                  <tr key={s.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                    <td className="px-4 py-2.5 font-medium text-[#242424]">
                      {s.profiles?.full_name ?? '-'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={s.status === 'open' ? 'success' : 'neutral'}>
                        {s.status === 'open' ? 'Buka' : 'Tutup'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                      {formatIDR(s.opening_cash)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                      {s.physical_cash_count != null ? formatIDR(s.physical_cash_count) : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                      {s.discrepancy != null ? formatIDR(s.discrepancy) : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-[#96918A] tabular-nums">
                      {formatDateTime(s.opened_at)}
                    </td>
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
