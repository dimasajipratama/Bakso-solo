import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Wallet, Pencil, Ban, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR, formatDate } from '@/lib/format';
import type { FinancialTransaction } from '@/types/database';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';

interface SuddenExpenseFormState {
  item_name: string;
  amount: string;
  vendor_name: string;
  payment_method: 'cash' | 'bank_transfer';
  notes: string;
  tx_date: string;
}

const getTodayDate = () => new Date().toISOString().split('T')[0];

const emptyForm = (): SuddenExpenseFormState => ({
  item_name: '',
  amount: '',
  vendor_name: '',
  payment_method: 'cash',
  notes: '',
  tx_date: getTodayDate(),
});

export function FinancePage() {
  const { businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canCreate = hasPermission('finance.create');
  const canDelete = hasPermission('finance.delete');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<FinancialTransaction | null>(null);
  const [form, setForm] = useState<SuddenExpenseFormState>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);

  const [voidingTx, setVoidingTx] = useState<FinancialTransaction | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);

  const [datePreset, setDatePreset] = useState<'all' | 'today' | '7d' | 'month' | 'custom'>('all');
  const [startDate, setStartDate] = useState(getTodayDate);
  const [endDate, setEndDate] = useState(getTodayDate);
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');

  const getDateRange = () => {
    const today = getTodayDate();
    if (datePreset === 'today') return { from: today, to: today };
    if (datePreset === '7d') {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      return { from: d.toISOString().split('T')[0], to: today };
    }
    if (datePreset === 'month') {
      const d = new Date();
      return { from: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, to: today };
    }
    if (datePreset === 'custom') return { from: startDate, to: endDate };
    return null;
  };

  const { data: transactions, isLoading, isError, error } = useQuery({
    queryKey: ['financial-transactions', businessId, datePreset, startDate, endDate, typeFilter],
    enabled: !!businessId,
    queryFn: async () => {
      let query = supabase
        .from('financial_transactions')
        .select('*, financial_categories(name)')
        .eq('business_id', businessId!);

      const range = getDateRange();
      if (range?.from) query = query.gte('tx_date', range.from);
      if (range?.to) query = query.lte('tx_date', range.to);
      if (typeFilter !== 'all') query = query.eq('tx_type', typeFilter);

      const { data, error } = await query
        .order('tx_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return data as Array<FinancialTransaction & { source_type?: string | null }>;
    },
  });

  const { data: openShift } = useQuery({
    queryKey: ['open-cash-session', businessId],
    enabled: !!businessId && isFormOpen,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cash_sessions')
        .select('id, expected_cash')
        .eq('business_id', businessId!)
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const invalidateFinanceQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['financial-transactions', businessId] });
    queryClient.invalidateQueries({ queryKey: ['cash-sessions'] });
    queryClient.invalidateQueries({ queryKey: ['open-cash-session', businessId] });
    queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
    queryClient.invalidateQueries({ queryKey: ['journals'] });
    queryClient.invalidateQueries({ queryKey: ['trial-balance'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (payload: SuddenExpenseFormState) => {
      const amountNum = Number(payload.amount);
      if (!payload.item_name.trim()) {
        throw new Error('Nama bahan/barang wajib diisi.');
      }
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        throw new Error('Jumlah pengeluaran harus lebih dari 0.');
      }

      if (editingTx) {
        const { error } = await supabase.rpc('update_sudden_expense_atomic', {
          p_business_id: businessId!,
          p_tx_id: editingTx.id,
          p_item_name: payload.item_name.trim(),
          p_amount: amountNum,
          p_vendor_name: payload.vendor_name.trim() || null,
          p_payment_method: payload.payment_method,
          p_notes: payload.notes.trim() || null,
          p_tx_date: payload.tx_date,
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.rpc('record_sudden_expense_atomic', {
          p_business_id: businessId!,
          p_item_name: payload.item_name.trim(),
          p_amount: amountNum,
          p_vendor_name: payload.vendor_name.trim() || null,
          p_payment_method: payload.payment_method,
          p_notes: payload.notes.trim() || null,
          p_tx_date: payload.tx_date,
          p_idempotency_key: crypto.randomUUID(),
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      invalidateFinanceQueries();
      setIsFormOpen(false);
      setEditingTx(null);
      setForm(emptyForm());
      setFormError(null);
    },
    onError: (err: Error) => {
      setFormError(err.message || 'Gagal menyimpan pengeluaran mendadak.');
    },
  });

  const voidMutation = useMutation({
    mutationFn: async ({ txId, reason }: { txId: string; reason: string }) => {
      const { error } = await supabase.rpc('void_financial_transaction_atomic', {
        p_business_id: businessId!,
        p_tx_id: txId,
        p_reason: reason.trim() || 'Dibatalkan oleh pengguna',
      });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateFinanceQueries();
      setVoidingTx(null);
      setVoidReason('');
      setVoidError(null);
    },
    onError: (err: Error) => {
      setVoidError(err.message || 'Gagal membatalkan transaksi.');
    },
  });

  const openCreateModal = () => {
    setEditingTx(null);
    setForm(emptyForm());
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (tx: FinancialTransaction) => {
    setEditingTx(tx);
    setForm({
      item_name: tx.item_name ?? tx.description ?? '',
      amount: String(tx.amount),
      vendor_name: tx.vendor_name ?? '',
      payment_method: tx.payment_method === 'bank_transfer' ? 'bank_transfer' : 'cash',
      notes: tx.notes ?? '',
      tx_date: tx.tx_date,
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate(form);
  };

  const handleVoidSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidingTx) return;
    setVoidError(null);
    voidMutation.mutate({ txId: voidingTx.id, reason: voidReason });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Manajemen Keuangan"
        description="Catatan pemasukan & pengeluaran operasional terintegrasi jurnal"
        actions={
          canCreate ? (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Pengeluaran Mendadak
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E9E6E0] bg-white p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'Semua' },
            { id: 'today', label: 'Hari Ini' },
            { id: '7d', label: '7 Hari Terakhir' },
            { id: 'month', label: 'Bulan Ini' },
            { id: 'custom', label: 'Rentang Tanggal' },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setDatePreset(preset.id as typeof datePreset)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                datePreset === preset.id
                  ? 'bg-[#A74738] text-white'
                  : 'border border-[#E9E6E0] bg-[#F7F6F2] text-[#77736D] hover:text-[#242424]'
              }`}
            >
              {preset.label}
            </button>
          ))}
          {datePreset === 'custom' && (
            <div className="flex items-center gap-1.5 pl-1">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-md border border-[#E9E6E0] px-2 py-1 text-xs text-[#242424]"
              />
              <span className="text-xs text-[#96918A]">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-md border border-[#E9E6E0] px-2 py-1 text-xs text-[#242424]"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {[
            { id: 'all', label: 'Semua Tipe' },
            { id: 'income', label: 'Pemasukan' },
            { id: 'expense', label: 'Pengeluaran' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTypeFilter(t.id as typeof typeFilter)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                typeFilter === t.id
                  ? 'bg-[#242424] text-white'
                  : 'border border-[#E9E6E0] bg-white text-[#77736D] hover:bg-[#F7F6F2]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {isError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Gagal memuat transaksi: {(error as Error)?.message ?? 'Terjadi kesalahan'}</span>
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">No. Transaksi</th>
                <th className="px-4 py-2.5">Tanggal</th>
                <th className="px-4 py-2.5">Tipe</th>
                <th className="px-4 py-2.5">Kategori</th>
                <th className="px-4 py-2.5">Sumber</th>
                <th className="px-4 py-2.5">Metode</th>
                <th className="px-4 py-2.5">Deskripsi</th>
                <th className="px-4 py-2.5 text-right">Jumlah</th>
                {(canCreate || canDelete) && <th className="px-4 py-2.5 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={canCreate || canDelete ? 9 : 8} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat transaksi...
                  </td>
                </tr>
              ) : (transactions ?? []).length === 0 ? (
                <tr>
                  <td colSpan={canCreate || canDelete ? 9 : 8}>
                    <EmptyState
                      icon={Wallet}
                      title="Belum ada transaksi keuangan"
                      description="Catatan pemasukan dan pengeluaran akan tampil di sini."
                    />
                  </td>
                </tr>
              ) : (
                transactions?.map((tx) => {
                  const isVoided = tx.status === 'voided';
                  return (
                    <tr
                      key={tx.id}
                      className={`transition-colors hover:bg-[#F7F6F2]/70 ${isVoided ? 'opacity-60' : ''}`}
                    >
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#242424]">
                        <div className={isVoided ? 'line-through' : ''}>{tx.tx_number}</div>
                        {isVoided && (
                          <div className="mt-1">
                            <Badge variant="neutral">Dibatalkan</Badge>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#96918A] tabular-nums">
                        {formatDate(tx.tx_date)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={tx.tx_type === 'income' ? 'success' : 'danger'}>
                          {tx.tx_type === 'income' ? 'Pemasukan' : 'Pengeluaran'}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-[#242424]">
                        {tx.financial_categories?.name ?? '-'}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#77736D]">
                        {tx.source_type === 'payment'
                          ? 'Penjualan'
                          : tx.source_type === 'purchase'
                            ? 'Pembelian'
                            : tx.source_type === 'supplier_payment'
                              ? 'Pelunasan Utang'
                              : tx.is_sudden_expense
                                ? 'Pengeluaran Mendadak'
                                : 'Manual'}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium uppercase text-[#77736D]">
                        {tx.payment_method === 'bank_transfer' ? 'Transfer' : tx.payment_method === 'cash' ? 'Tunai' : tx.payment_method}
                      </td>
                      <td className="px-4 py-2.5 text-[#77736D]">
                        <div className={isVoided ? 'line-through' : ''}>{tx.description}</div>
                        {isVoided && tx.void_reason && (
                          <div className="mt-0.5 text-[11px] text-[#96918A]">
                            Alasan: {tx.void_reason}
                          </div>
                        )}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums ${isVoided ? 'line-through' : ''}`}>
                        {formatIDR(tx.amount)}
                      </td>
                      {(canCreate || canDelete) && (
                        <td className="px-4 py-2.5 text-right">
                          {!isVoided && (
                            <div className="inline-flex items-center gap-1">
                              {canCreate && tx.is_sudden_expense && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(tx)}
                                  className="rounded-md p-1.5 text-[#77736D] hover:bg-[#EFECE6] hover:text-[#242424]"
                                  title="Edit pengeluaran"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVoidingTx(tx);
                                    setVoidReason('');
                                    setVoidError(null);
                                  }}
                                  className="rounded-md p-1.5 text-[#B42318] hover:bg-[#FEE4E2]"
                                  title="Batalkan transaksi"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingTx(null);
        }}
        title={editingTx ? 'Edit Pengeluaran Mendadak' : 'Catat Pengeluaran Mendadak'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-3 text-xs text-[#B42318]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">
              Nama Bahan / Barang <span className="text-[#B42318]">*</span>
            </label>
            <input
              type="text"
              required
              value={form.item_name}
              onChange={(e) => setForm({ ...form, item_name: e.target.value })}
              placeholder="Contoh: Bawang merah, gas LPG, plastik kemasan"
              className="w-full rounded-lg border border-[#E9E6E0] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#B83A24] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#242424]">
                Jumlah (Rp) <span className="text-[#B42318]">*</span>
              </label>
              <input
                type="number"
                required
                min={1}
                step="1"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="50000"
                className="w-full rounded-lg border border-[#E9E6E0] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#B83A24] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#242424]">
                Tanggal Transaksi <span className="text-[#B42318]">*</span>
              </label>
              <input
                type="date"
                required
                value={form.tx_date}
                onChange={(e) => setForm({ ...form, tx_date: e.target.value })}
                className="w-full rounded-lg border border-[#E9E6E0] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#B83A24] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#242424]">
                Metode Pembayaran <span className="text-[#B42318]">*</span>
              </label>
              <select
                value={form.payment_method}
                onChange={(e) =>
                  setForm({ ...form, payment_method: e.target.value as 'cash' | 'bank_transfer' })
                }
                className="w-full rounded-lg border border-[#E9E6E0] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#B83A24] focus:outline-none"
              >
                <option value="cash">Tunai (Kas Shift Aktif)</option>
                <option value="bank_transfer">Transfer (Rekening)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#242424]">
                Nama Toko / Penjual (Opsional)
              </label>
              <input
                type="text"
                value={form.vendor_name}
                onChange={(e) => setForm({ ...form, vendor_name: e.target.value })}
                placeholder="Contoh: Toko Pak Budi"
                className="w-full rounded-lg border border-[#E9E6E0] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#B83A24] focus:outline-none"
              />
            </div>
          </div>

          {form.payment_method === 'cash' && !openShift && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FEDF89] bg-[#FFFAEB] p-3 text-xs text-[#B54708]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Tidak ada shift kas aktif. Buka shift terlebih dahulu di menu Shift Kas untuk mencatat pengeluaran tunai.
              </span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">
              Catatan (Opsional)
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Keterangan tambahan..."
              className="w-full rounded-lg border border-[#E9E6E0] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#B83A24] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setIsFormOpen(false);
                setEditingTx(null);
              }}
            >
              Batal
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Menyimpan...' : editingTx ? 'Simpan Perubahan' : 'Simpan Pengeluaran'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!voidingTx}
        onClose={() => setVoidingTx(null)}
        title="Batalkan Transaksi Keuangan"
      >
        <form onSubmit={handleVoidSubmit} className="space-y-4">
          {voidError && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-3 text-xs text-[#B42318]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{voidError}</span>
            </div>
          )}

          <p className="text-sm text-[#77736D]">
            Anda yakin ingin membatalkan transaksi{' '}
            <span className="font-mono font-medium text-[#242424]">{voidingTx?.tx_number}</span>{' '}
            senilai <span className="font-medium text-[#242424]">{voidingTx ? formatIDR(voidingTx.amount) : ''}</span>?
            Jurnal pembalik akan dibuat otomatis dan kas shift akan dikembalikan jika shift masih terbuka.
          </p>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">
              Alasan Pembatalan
            </label>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Contoh: Salah input nominal / transaksi batal"
              className="w-full rounded-lg border border-[#E9E6E0] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#B83A24] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setVoidingTx(null)}>
              Tutup
            </Button>
            <Button type="submit" variant="danger" disabled={voidMutation.isPending}>
              {voidMutation.isPending ? 'Membatalkan...' : 'Ya, Batalkan Transaksi'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
