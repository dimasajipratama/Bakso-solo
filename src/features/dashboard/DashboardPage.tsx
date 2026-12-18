import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useNotifications } from '@/hooks/useNotifications';
import { formatIDR, formatDateTime } from '@/lib/format';
import {
  AlertTriangle,
  Clock,
  DollarSign,
  ShoppingBag,
  TrendingUp,
  Receipt,
  Plus,
  ArrowRight,
} from 'lucide-react';
import { Badge, Button, Card, EmptyState, PageHeader, StatCard } from '@/components/ui';

export function DashboardPage() {
  const { businessId, hasPermission } = useAuth();
  const { connectionStatus } = useNotifications();
  const canViewFinance = hasPermission('finance.view');

  const { data: summary, isLoading, error } = useQuery({
    queryKey: ['dashboard-summary', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_dashboard_summary', {
        p_business_id: businessId,
      });
      if (rpcErr) throw rpcErr;
      return data as {
        sales_today: number;
        orders_count: number;
        cogs_today: number;
        expenses_today: number;
        estimated_profit: number;
        critical_stock_count: number;
        open_shifts_count: number;
      };
    },
  });

  const { data: recentOrders } = useQuery({
    queryKey: ['recent-orders', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('orders')
        .select('id, order_number, status, total_amount, paid_amount, created_at')
        .eq('business_id', businessId!)
        .order('created_at', { ascending: false })
        .limit(8);
      if (err) throw err;
      return data;
    },
  });

  const { data: todayOrderCounts } = useQuery({
    queryKey: ['dashboard-order-counts', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const { data, error: err } = await supabase
        .from('orders')
        .select('status')
        .eq('business_id', businessId!)
        .gte('created_at', startOfDay.toISOString());
      if (err) throw err;

      const rows = data ?? [];
      let newCount = 0;
      let processingCount = 0;
      let completedCount = 0;
      for (const row of rows) {
        const s = String(row.status);
        if (s === 'pending' || s === 'open') newCount += 1;
        else if (s === 'processing' || s === 'preparing' || s === 'in_progress' || s === 'cooking') processingCount += 1;
        else if (s === 'completed' || s === 'paid') completedCount += 1;
      }
      return {
        totalToday: rows.length,
        newCount,
        processingCount,
        completedCount,
      };
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Dashboard Operasional"
          description="Ringkasan kinerja bisnis hari ini secara real-time"
        />
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i} className="h-24 animate-pulse bg-[#F1EFEA]/60 p-4">
              <div className="h-3 w-24 rounded bg-[#E9E6E0]" />
              <div className="mt-3 h-6 w-32 rounded bg-[#E9E6E0]" />
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-[#F3D0D0] bg-[#FDF1F1] p-4 text-[13px] text-[#A32D2C]">
        Gagal memuat dashboard: {(error as Error).message}
      </div>
    );
  }

  const orderStatusVariant = (status: string) => {
    if (status === 'completed' || status === 'paid') return 'success';
    if (status === 'cancelled' || status === 'void') return 'danger';
    if (status === 'pending' || status === 'open') return 'warning';
    return 'neutral';
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard Operasional"
        description="Ringkasan omzet, pesanan, pengeluaran, dan status operasional hari ini"
        actions={
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                connectionStatus === 'live'
                  ? 'border-[#B8DEC9] bg-[#EEF7F2] text-[#1E6B47]'
                  : connectionStatus === 'reconnecting'
                    ? 'border-[#EBD6B0] bg-[#FDF6E9] text-[#965D14]'
                    : 'border-[#F3D0D0] bg-[#FDF1F1] text-[#A32D2C]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionStatus === 'live'
                    ? 'animate-pulse bg-[#1E6B47]'
                    : connectionStatus === 'reconnecting'
                      ? 'animate-pulse bg-[#D97706]'
                      : 'bg-[#A32D2C]'
                }`}
              />
              {connectionStatus === 'live'
                ? 'LIVE'
                : connectionStatus === 'reconnecting'
                  ? 'Reconnecting'
                  : 'Offline'}
            </span>
            <Link to="/orders/new">
              <Button>
                <Plus className="h-4 w-4" />
                Pesanan Baru
              </Button>
            </Link>
          </div>
        }
      />

      {/* Live Order Operations Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3.5">
        <Card className="px-3.5 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#96918A]">
            Pesanan Hari Ini
          </div>
          <div className="mt-1 text-xl font-bold text-[#242424] tabular-nums">
            {todayOrderCounts?.totalToday ?? summary?.orders_count ?? 0}
          </div>
        </Card>
        <Card className="px-3.5 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#965D14]">
            Pesanan Baru
          </div>
          <div className="mt-1 text-xl font-bold text-[#965D14] tabular-nums">
            {todayOrderCounts?.newCount ?? 0}
          </div>
        </Card>
        <Card className="px-3.5 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1D4ED8]">
            Sedang Diproses
          </div>
          <div className="mt-1 text-xl font-bold text-[#1D4ED8] tabular-nums">
            {todayOrderCounts?.processingCount ?? 0}
          </div>
        </Card>
        <Card className="px-3.5 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1E6B47]">
            Pesanan Selesai
          </div>
          <div className="mt-1 text-xl font-bold text-[#1E6B47] tabular-nums">
            {todayOrderCounts?.completedCount ?? 0}
          </div>
        </Card>
      </div>

      {/* Primary KPIs */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4">
        <StatCard
          label="Omzet Hari Ini"
          value={formatIDR(summary?.sales_today)}
          subtext="Total penjualan kotor"
          icon={DollarSign}
          tone="brick"
        />
        <StatCard
          label="Jumlah Pesanan"
          value={String(summary?.orders_count ?? 0)}
          subtext="Transaksi tercatat"
          icon={ShoppingBag}
          tone="blue"
        />
        {canViewFinance && (
          <>
            <StatCard
              label="Pengeluaran"
              value={formatIDR(summary?.expenses_today)}
              subtext="Biaya operasional"
              icon={Receipt}
              tone="amber"
            />
            <StatCard
              label="Estimasi Profit"
              value={formatIDR(summary?.estimated_profit)}
              subtext={`HPP: ${formatIDR(summary?.cogs_today)}`}
              icon={TrendingUp}
              tone="emerald"
            />
          </>
        )}
      </div>

      {/* Operational Status Strip */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <Card className="flex items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#EEF7F2] text-[#1E6B47]">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#96918A]">
                Status Shift Kas
              </div>
              <div className="mt-0.5 text-[15px] font-semibold text-[#242424] tabular-nums">
                {summary?.open_shifts_count ?? 0} Sesi Kas Aktif
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Badge variant={(summary?.open_shifts_count ?? 0) > 0 ? 'info' : 'neutral'}>
              {(summary?.open_shifts_count ?? 0) > 0 ? 'Berjalan' : 'Tutup'}
            </Badge>
            <Link
              to="/shifts"
              className="rounded-md p-1.5 text-[#96918A] hover:bg-[#F1EFEA] hover:text-[#242424]"
              title="Kelola Shift"
            >
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </Card>

        <Card className="flex items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#FDF6E9] text-[#965D14]">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#96918A]">
                Stok Perlu Diperhatikan
              </div>
              <div className="mt-0.5 text-[15px] font-semibold text-[#242424] tabular-nums">
                {summary?.critical_stock_count ?? 0} Bahan Baku Kritis
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Badge variant={(summary?.critical_stock_count ?? 0) > 0 ? 'warning' : 'success'}>
              {(summary?.critical_stock_count ?? 0) > 0 ? 'Perlu Restock' : 'Aman'}
            </Badge>
            <Link
              to="/inventory"
              className="rounded-md p-1.5 text-[#96918A] hover:bg-[#F1EFEA] hover:text-[#242424]"
              title="Lihat Inventaris"
            >
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </Card>
      </div>

      {/* Recent Operational Activity */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E9E6E0] px-4 py-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[#242424]">
              Aktivitas Operasional Terbaru
            </h2>
            <p className="text-xs text-[#77736D]">8 transaksi pesanan terakhir yang tercatat</p>
          </div>
          <Link
            to="/orders"
            className="text-xs font-medium text-[#A74738] hover:underline"
          >
            Lihat semua
          </Link>
        </div>

        {!recentOrders || recentOrders.length === 0 ? (
          <EmptyState
            icon={ShoppingBag}
            title="Belum ada pesanan hari ini"
            description="Pesanan baru yang dibuat melalui kasir akan muncul di sini."
          />
        ) : (
          <>
            {/* Mobile Compact List */}
            <div className="divide-y divide-[#E9E6E0] sm:hidden">
              {recentOrders.map((order) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#242424]">
                        {order.order_number}
                      </span>
                      <Badge variant={orderStatusVariant(order.status)}>
                        {order.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-[#77736D]">
                      {formatDateTime(order.created_at)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[13px] font-semibold text-[#242424] tabular-nums">
                      {formatIDR(order.total_amount)}
                    </p>
                    <p className="text-[11px] text-[#77736D] tabular-nums">
                      Bayar {formatIDR(order.paid_amount)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                <tr>
                  <th className="px-4 py-2.5">No. Pesanan</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5 text-right">Dibayar</th>
                  <th className="px-4 py-2.5 text-right">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9E6E0]">
                {recentOrders.map((order) => (
                  <tr
                    key={order.id}
                    className="transition-colors hover:bg-[#F7F6F2]/70"
                  >
                    <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#242424]">
                      {order.order_number}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant={orderStatusVariant(order.status)}>
                        {order.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                      {formatIDR(order.total_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                      {formatIDR(order.paid_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-[#96918A] tabular-nums">
                      {formatDateTime(order.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
