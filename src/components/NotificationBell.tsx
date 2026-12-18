import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, BellRing, CheckCheck, Volume2, VolumeX, X } from 'lucide-react';
import { useNotifications } from '@/hooks/useNotifications';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { formatDateTime } from '@/lib/format';
import { OrderDetailModal } from '@/features/orders/OrderDetailModal';
import type { Order } from '@/types/database';

export function NotificationBell() {
  const { businessId, hasPermission } = useAuth();
  const canViewOrders = hasPermission('orders.view');
  const {
    notifications,
    unreadCount,
    connectionStatus,
    soundEnabled,
    toggleSound,
    browserNotificationsEnabled,
    browserPermission,
    toggleBrowserNotifications,
    markAsRead,
    markAllAsRead,
    toasts,
    dismissToast,
    activeOrderId,
    openOrderInvoice,
    closeOrderInvoice,
  } = useNotifications();

  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { data: activeOrder } = useQuery({
    queryKey: ['notification-order-detail', businessId, activeOrderId],
    enabled: Boolean(businessId && activeOrderId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('id', activeOrderId!)
        .eq('business_id', businessId!)
        .single();
      if (error) throw error;
      return data as Order;
    },
  });

  const orderStatusVariant = (status: string): 'success' | 'danger' | 'warning' | 'info' | 'neutral' => {
    if (status === 'completed' || status === 'paid') return 'success';
    if (status === 'cancelled' || status === 'void') return 'danger';
    if (status === 'pending' || status === 'open') return 'warning';
    return 'neutral';
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  if (!canViewOrders) return null;

  return (
    <>
      <div className="relative flex items-center gap-2" ref={dropdownRef}>
        {/* Compact LIVE status dot */}
        <span
          title={
            connectionStatus === 'live'
              ? 'Realtime: LIVE'
              : connectionStatus === 'reconnecting'
                ? 'Realtime: Reconnecting...'
                : 'Realtime: Offline'
          }
          className={`hidden items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold sm:inline-flex ${
            connectionStatus === 'live'
              ? 'border-[#B8DEC9] bg-[#EEF7F2] text-[#1E6B47]'
              : connectionStatus === 'reconnecting'
                ? 'border-[#EBD6B0] bg-[#FDF6E9] text-[#965D14]'
                : 'border-[#F3D0D0] bg-[#FDF1F1] text-[#A32D2C]'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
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

        {/* Bell Button */}
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label="Notifikasi pesanan"
          className="relative flex h-9 w-9 items-center justify-center rounded-md border border-[#E9E6E0] bg-white text-[#524E48] transition-colors hover:bg-[#F7F6F2] hover:text-[#242424]"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#A74738] px-1 text-[10px] font-bold text-white tabular-nums">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {/* Dropdown Panel */}
        {open && (
          <div className="fixed inset-x-3 top-14 z-50 rounded-xl border border-[#E9E6E0] bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
            <div className="flex items-center justify-between border-b border-[#E9E6E0] px-4 py-3">
              <div>
                <div className="text-[13px] font-semibold text-[#242424]">
                  Notifikasi Pesanan
                </div>
                <div className="text-[11px] text-[#77736D]">
                  {unreadCount > 0 ? `${unreadCount} belum dibaca` : 'Semua sudah dibaca'}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleSound}
                  title={soundEnabled ? 'Matikan suara notifikasi' : 'Aktifkan suara notifikasi'}
                  className="rounded-md p-1.5 text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]"
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-[#1E6B47]" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-[#96918A]" />
                  )}
                </button>
                {browserPermission !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={toggleBrowserNotifications}
                    title={
                      browserNotificationsEnabled && browserPermission === 'granted'
                        ? 'Nonaktifkan notifikasi browser'
                        : 'Aktifkan notifikasi browser'
                    }
                    className="rounded-md p-1.5 text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]"
                  >
                    <BellRing
                      className={`h-4 w-4 ${
                        browserNotificationsEnabled && browserPermission === 'granted'
                          ? 'text-[#1E6B47]'
                          : 'text-[#96918A]'
                      }`}
                    />
                  </button>
                )}
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllAsRead()}
                    title="Tandai semua sudah dibaca"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#A74738] hover:bg-[#FAF1EF]"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Baca semua
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-96 divide-y divide-[#E9E6E0] overflow-y-auto">
              {notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-[12px] text-[#96918A]">
                  Belum ada notifikasi pesanan.
                </div>
              ) : (
                notifications.map((notif) => (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => {
                      if (notif.order_id) {
                        openOrderInvoice(notif.order_id, notif.id);
                      } else if (!notif.is_read) {
                        void markAsRead(notif.id);
                      }
                      setOpen(false);
                    }}
                    className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-[#FAF8F5] ${
                      !notif.is_read ? 'bg-[#FAF1EF]/60' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[#242424]">
                        {notif.title}
                      </span>
                      {!notif.is_read && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#A74738]" />
                      )}
                    </div>
                    <p className="text-[12px] leading-snug text-[#524E48]">{notif.message}</p>
                    <span className="text-[10px] text-[#96918A]">
                      {formatDateTime(notif.created_at)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 lg:bottom-5">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              onClick={() => {
                openOrderInvoice(toast.orderId, toast.notificationId);
                dismissToast(toast.id);
              }}
              className="cursor-pointer rounded-xl border border-[#E9E6E0] bg-white p-3.5 shadow-lg transition-all hover:border-[#A74738]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#A74738]" />
                  <span className="text-[13px] font-semibold text-[#242424]">{toast.title}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissToast(toast.id);
                  }}
                  className="rounded p-0.5 text-[#96918A] hover:bg-[#F1EFEA] hover:text-[#242424]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-1.5 space-y-0.5 text-[12px] text-[#524E48]">
                <div className="font-semibold text-[#242424]">Invoice: {toast.orderNumber}</div>
                <div>Pelanggan: {toast.customerName}</div>
                <div>Jenis: {toast.orderTypeLabel}</div>
                <div className="font-semibold text-[#A74738]">Total: {toast.totalFormatted}</div>
                <div className="flex items-center justify-between pt-1 text-[11px] text-[#96918A]">
                  <span>Dibuat oleh: {toast.actorName}</span>
                  <span>{toast.timeFormatted}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Global Order Invoice Modal */}
      {activeOrderId && (
        <OrderDetailModal
          order={activeOrder ?? null}
          onClose={closeOrderInvoice}
          statusVariant={orderStatusVariant}
        />
      )}
    </>
  );
}
