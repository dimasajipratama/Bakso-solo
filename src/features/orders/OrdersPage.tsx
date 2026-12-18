import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  XCircle,
  CreditCard,
  ShoppingBag,
  Eye,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR, formatDateTime, generateIdempotencyKey } from '@/lib/format';
import type { Order, PaymentMethod } from '@/types/database';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';
import { OrderDetailModal } from './OrderDetailModal';
import {
  ORDER_FILTER_OPTIONS,
  formatCountdown,
  formatJakartaTime,
  getOrderStatusLabel,
  getRemainingSeconds,
} from './orderStatusUtils';

function getTodayJakartaYMD(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftYMD(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatDateIndoLong(ymd: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${ymd}T12:00:00+07:00`));
}

export function OrdersPage() {
  const { businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayJakartaYMD());
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data: dateOrders, isLoading } = useQuery({
    queryKey: ['orders', businessId, selectedDate],
    enabled: !!businessId,
    queryFn: async () => {
      let q = supabase
        .from('orders')
        .select('*, customers(name)')
        .eq('business_id', businessId!)
        .order('created_at', { ascending: false });

      if (selectedDate !== 'all') {
        q = q
          .gte('created_at', `${selectedDate}T00:00:00+07:00`)
          .lte('created_at', `${selectedDate}T23:59:59.999+07:00`);
      } else {
        q = q.limit(200);
      }

      const { data, error } = await q;
      if (error) throw error;
      return data as Order[];
    },
  });

  const orders = useMemo(() => {
    const list = dateOrders ?? [];
    if (statusFilter === 'all') return list;
    return list.filter((o) => o.status === statusFilter);
  }, [dateOrders, statusFilter]);

  useEffect(() => {
    const processingOrders = (dateOrders ?? []).filter((o) => o.status === 'processing');
    if (processingOrders.length === 0) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      const anyDue = processingOrders.some(
        (o) => getRemainingSeconds(o.processing_started_at, o.processing_duration_seconds ?? 300, current) <= 0
      );
      if (anyDue) {
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [dateOrders, queryClient]);

  const dailySummary = useMemo(() => {
    const list = dateOrders ?? [];
    const active = list.filter((o) => o.status !== 'cancelled');
    const completedCount = list.filter((o) => o.status === 'completed').length;
    const cancelledCount = list.filter((o) => o.status === 'cancelled').length;
    const totalOrderValue = active.reduce((sum, o) => sum + Number(o.total_amount ?? 0), 0);
    const totalPaid = active.reduce((sum, o) => sum + Number(o.paid_amount ?? 0), 0);
    const totalUnpaid = active.reduce(
      (sum, o) => sum + Math.max(0, Number(o.total_amount ?? 0) - Number(o.paid_amount ?? 0)),
      0
    );

    return {
      totalOrders: list.length,
      totalOrderValue,
      totalPaid,
      completedCount,
      cancelledCount,
      totalUnpaid,
    };
  }, [dateOrders]);

  const payMutation = useMutation({
    mutationFn: async () => {
      if (!selectedOrder) return;
      const { error } = await supabase.rpc('process_payment_atomic', {
        p_business_id: businessId,
        p_order_id: selectedOrder.id,
        p_payment_method: payMethod,
        p_amount: Number(payAmount),
        p_idempotency_key: generateIdempotencyKey('PAY'),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setActionError(null);
      setSelectedOrder(null);
      setPayAmount('');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const cancelMutation = useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await supabase.rpc('cancel_order_atomic', {
        p_business_id: businessId,
        p_order_id: orderId,
        p_reason: 'Dibatalkan oleh staff',
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const statusVariant = (status: string) => {
    if (status === 'completed' || status === 'paid') return 'success';
    if (status === 'cancelled' || status === 'void') return 'danger';
    if (status === 'pending' || status === 'open') return 'warning';
    if (status === 'processing') return 'info';
    return 'neutral';
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Manajemen Pesanan"
        description="Daftar transaksi, pembayaran, dan penyelesaian pesanan"
        actions={
          hasPermission('orders.create') && (
            <Link to="/orders/new">
              <Button>
                <Plus className="h-4 w-4" />
                Pesanan Baru
              </Button>
            </Link>
          )
        }
      />

      {actionError && (
        <div className="rounded-lg border border-[#F3D0D0] bg-[#FDF1F1] px-4 py-3 text-[13px] text-[#A32D2C]">
          {actionError}
        </div>
      )}

      {/* Filter Tabs & Date Picker */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {ORDER_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setStatusFilter(opt.value)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === opt.value
                  ? 'bg-[#A74738] text-white'
                  : 'border border-[#E9E6E0] bg-white text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setSelectedDate((prev) =>
                prev === 'all' ? shiftYMD(getTodayJakartaYMD(), -1) : shiftYMD(prev, -1)
              )
            }
            title="Tanggal sebelumnya"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E9E6E0] bg-white text-[#77736D] transition-colors hover:bg-[#F1EFEA] hover:text-[#242424]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <label className="relative inline-flex items-center gap-2 rounded-md border border-[#E9E6E0] bg-white px-3 py-1.5 text-xs font-medium text-[#242424] hover:bg-[#F7F6F2]">
            <Calendar className="h-3.5 w-3.5 text-[#77736D]" />
            <span>
              {selectedDate === 'all' ? 'Semua Tanggal' : formatDateIndoLong(selectedDate)}
            </span>
            <input
              type="date"
              value={selectedDate === 'all' ? '' : selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              aria-label="Pilih tanggal"
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>

          <button
            type="button"
            onClick={() =>
              setSelectedDate((prev) =>
                prev === 'all' ? getTodayJakartaYMD() : shiftYMD(prev, 1)
              )
            }
            title="Tanggal berikutnya"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E9E6E0] bg-white text-[#77736D] transition-colors hover:bg-[#F1EFEA] hover:text-[#242424]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setSelectedDate('all')}
            className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              selectedDate === 'all'
                ? 'bg-[#A74738] text-white'
                : 'border border-[#E9E6E0] bg-white text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]'
            }`}
          >
            Semua Tanggal
          </button>
        </div>
      </div>

      {/* Compact Daily Summary */}
      <Card className="px-4 py-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <p className="text-[11px] font-medium text-[#77736D]">Jumlah Pesanan</p>
            <p className="mt-0.5 text-sm font-semibold text-[#242424] tabular-nums">
              {dailySummary.totalOrders}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#77736D]">Total Nilai Pesanan</p>
            <p className="mt-0.5 text-sm font-semibold text-[#242424] tabular-nums">
              {formatIDR(dailySummary.totalOrderValue)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#77736D]">Pembayaran Diterima</p>
            <p className="mt-0.5 text-sm font-semibold text-[#1E6B47] tabular-nums">
              {formatIDR(dailySummary.totalPaid)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#77736D]">Pesanan Selesai</p>
            <p className="mt-0.5 text-sm font-semibold text-[#242424] tabular-nums">
              {dailySummary.completedCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#77736D]">Pesanan Dibatalkan</p>
            <p className="mt-0.5 text-sm font-semibold text-[#A32D2C] tabular-nums">
              {dailySummary.cancelledCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#77736D]">Sisa Belum Lunas</p>
            <p className="mt-0.5 text-sm font-semibold text-[#B45309] tabular-nums">
              {formatIDR(dailySummary.totalUnpaid)}
            </p>
          </div>
        </div>
      </Card>

      {/* Orders List (Mobile) & Table (Desktop) */}
      <Card className="overflow-hidden">
        {/* Mobile Card List */}
        <div className="divide-y divide-[#E9E6E0] sm:hidden">
          {isLoading ? (
            <div className="px-4 py-8 text-center text-[13px] text-[#96918A]">
              Memuat pesanan...
            </div>
          ) : (orders ?? []).length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="Tidak ada pesanan"
              description="Belum ada pesanan dengan filter status yang dipilih."
            />
          ) : (
            orders?.map((order) => (
              <div key={order.id} className="space-y-3 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#242424]">
                        {order.order_number}
                      </span>
                      <Badge variant={statusVariant(order.status)}>
                        {getOrderStatusLabel(order.status)}
                      </Badge>
                    </div>
                    {order.status === 'processing' && order.processing_started_at && (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#2F5E8E]">
                        <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                          <Clock className="h-3 w-3" />
                          {formatCountdown(
                            getRemainingSeconds(
                              order.processing_started_at,
                              order.processing_duration_seconds ?? 300,
                              nowMs
                            )
                          )}
                        </span>
                        <span className="text-[#77736D]">
                          Mulai {formatJakartaTime(order.processing_started_at)} • Selesai otomatis
                        </span>
                      </div>
                    )}
                    <p className="mt-1 truncate text-[13px] text-[#77736D]">
                      {order.customers?.name ?? 'Umum'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[14px] font-semibold text-[#242424] tabular-nums">
                      {formatIDR(order.total_amount)}
                    </p>
                    <p className="text-[11px] text-[#77736D] tabular-nums">
                      Bayar {formatIDR(order.paid_amount)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#96918A] tabular-nums">
                    {formatDateTime(order.created_at)}
                  </span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setDetailOrder(order)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Detail
                    </Button>
                    {order.status !== 'cancelled' &&
                      order.paid_amount < order.total_amount &&
                      hasPermission('payments.process') && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSelectedOrder(order);
                            setPayAmount(String(order.total_amount - order.paid_amount));
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Bayar
                        </Button>
                      )}
                    {(order.status === 'pending' || order.status === 'processing') &&
                      hasPermission('orders.cancel') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => cancelMutation.mutate(order.id)}
                        className="text-[#A32D2C] hover:bg-[#FDF1F1] hover:text-[#A32D2C]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Batal
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">No. Order</th>
                <th className="px-4 py-2.5">Pelanggan</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-right">Dibayar</th>
                <th className="px-4 py-2.5">Waktu</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat pesanan...
                  </td>
                </tr>
              ) : (orders ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={ShoppingBag}
                      title="Tidak ada pesanan"
                      description="Belum ada pesanan dengan filter status yang dipilih."
                    />
                  </td>
                </tr>
              ) : (
                orders?.map((order) => (
                  <tr key={order.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#242424]">
                      {order.order_number}
                    </td>
                    <td className="px-4 py-2.5 text-[#77736D]">
                      {order.customers?.name ?? 'Umum'}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="space-y-1">
                        <Badge variant={statusVariant(order.status)}>
                          {getOrderStatusLabel(order.status)}
                        </Badge>
                        {order.status === 'processing' && order.processing_started_at && (
                          <div className="flex flex-col text-[11px] text-[#2F5E8E]">
                            <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                              <Clock className="h-3 w-3" />
                              {formatCountdown(
                                getRemainingSeconds(
                                  order.processing_started_at,
                                  order.processing_duration_seconds ?? 300,
                                  nowMs
                                )
                              )}
                            </span>
                            <span className="text-[10px] text-[#77736D]">
                              Mulai {formatJakartaTime(order.processing_started_at)} • Otomatis
                            </span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                      {formatIDR(order.total_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                      {formatIDR(order.paid_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#96918A] tabular-nums">
                      {formatDateTime(order.created_at)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDetailOrder(order)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Detail
                        </Button>
                        {order.status !== 'cancelled' &&
                          order.paid_amount < order.total_amount &&
                          hasPermission('payments.process') && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setSelectedOrder(order);
                                setPayAmount(String(order.total_amount - order.paid_amount));
                              }}
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              Bayar
                            </Button>
                          )}
                        {(order.status === 'pending' || order.status === 'processing') &&
                          hasPermission('orders.cancel') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => cancelMutation.mutate(order.id)}
                            className="text-[#A32D2C] hover:bg-[#FDF1F1] hover:text-[#A32D2C]"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Batal
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Order Detail Modal */}
      {/* Order Detail & Receipt Modal */}
      <OrderDetailModal
        order={detailOrder}
        onClose={() => setDetailOrder(null)}
        statusVariant={statusVariant}
      />

      {/* Payment Modal */}
      <Modal
        open={!!selectedOrder}
        onClose={() => setSelectedOrder(null)}
        title={`Pembayaran ${selectedOrder?.order_number ?? ''}`}
        description={
          selectedOrder
            ? `Sisa tagihan: ${formatIDR(selectedOrder.total_amount - selectedOrder.paid_amount)}`
            : undefined
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#242424]">
              Metode Pembayaran
            </label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
            >
              <option value="cash">Cash (Tunai)</option>
              <option value="qris">QRIS</option>
              <option value="bank_transfer">Transfer Bank</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#242424]">Jumlah Bayar</label>
            <input
              type="number"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] tabular-nums focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSelectedOrder(null)}>
              Batal
            </Button>
            <Button onClick={() => payMutation.mutate()} disabled={payMutation.isPending}>
              {payMutation.isPending ? 'Memproses...' : 'Simpan Pembayaran'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
