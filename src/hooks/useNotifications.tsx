import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR } from '@/lib/format';

export type RealtimeConnectionStatus = 'live' | 'reconnecting' | 'offline';

export interface AppNotification {
  id: string;
  business_id: string;
  recipient_user_id: string;
  actor_user_id: string | null;
  order_id: string | null;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface OrderToast {
  id: string;
  orderId: string;
  notificationId?: string;
  title: string;
  orderNumber: string;
  customerName: string;
  orderTypeLabel: string;
  totalFormatted: string;
  actorName: string;
  timeFormatted: string;
}

interface BroadcastPayload {
  event_id?: string;
  event_type?: string;
  order_id?: string;
  business_id?: string;
  actor_user_id?: string | null;
}

interface NotificationContextValue {
  notifications: AppNotification[];
  unreadCount: number;
  isLoadingNotifications: boolean;
  connectionStatus: RealtimeConnectionStatus;
  soundEnabled: boolean;
  toggleSound: () => void;
  browserNotificationsEnabled: boolean;
  browserPermission: NotificationPermission | 'unsupported';
  requestBrowserNotifications: () => Promise<void>;
  toggleBrowserNotifications: () => void;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  toasts: OrderToast[];
  dismissToast: (toastId: string) => void;
  activeOrderId: string | null;
  openOrderInvoice: (orderId: string, notificationId?: string) => void;
  closeOrderInvoice: () => void;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

const SOUND_STORAGE_KEY = 'bakso_notif_sound_enabled';
const BROWSER_NOTIF_STORAGE_KEY = 'bakso_browser_notif_enabled';

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.12);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);
    setTimeout(() => {
      void ctx.close();
    }, 450);
  } catch {
    // Ignore audio autoplay restrictions
  }
}

function formatOrderTypeLabel(orderType: string | null | undefined): string {
  if (orderType === 'delivery') return 'Delivery';
  if (orderType === 'takeaway') return 'Takeaway';
  return 'Dine-in';
}

function formatTimeShort(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user, businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canViewOrders = hasPermission('orders.view');

  const [connectionStatus, setConnectionStatus] = useState<RealtimeConnectionStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting'
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SOUND_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [browserNotificationsEnabled, setBrowserNotificationsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(BROWSER_NOTIF_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const [toasts, setToasts] = useState<OrderToast[]>([]);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const seenEventsRef = useRef<Set<string>>(new Set());
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const browserEnabledRef = useRef(browserNotificationsEnabled);
  browserEnabledRef.current = browserNotificationsEnabled;

  const { data: notifications = [], isLoading: isLoadingNotifications } = useQuery({
    queryKey: ['notifications', businessId, user?.id],
    enabled: Boolean(businessId && user?.id && canViewOrders),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('business_id', businessId!)
        .eq('recipient_user_id', user!.id)
        .order('created_at', { ascending: false })
        .limit(40);
      if (error) throw error;
      return (data ?? []) as AppNotification[];
    },
  });

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const dismissToast = useCallback((toastId: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== toastId));
  }, []);

  const markAsRead = useCallback(
    async (notificationId: string) => {
      if (!businessId || !user?.id) return;
      const nowIso = new Date().toISOString();
      queryClient.setQueryData<AppNotification[]>(
        ['notifications', businessId, user.id],
        (old) =>
          (old ?? []).map((n) =>
            n.id === notificationId ? { ...n, is_read: true, read_at: nowIso } : n
          )
      );
      await supabase
        .from('notifications')
        .update({ is_read: true, read_at: nowIso })
        .eq('id', notificationId)
        .eq('recipient_user_id', user.id);
    },
    [businessId, queryClient, user?.id]
  );

  const markAllAsRead = useCallback(async () => {
    if (!businessId || !user?.id) return;
    const nowIso = new Date().toISOString();
    queryClient.setQueryData<AppNotification[]>(
      ['notifications', businessId, user.id],
      (old) => (old ?? []).map((n) => ({ ...n, is_read: true, read_at: n.read_at ?? nowIso }))
    );
    await supabase
      .from('notifications')
      .update({ is_read: true, read_at: nowIso })
      .eq('business_id', businessId)
      .eq('recipient_user_id', user.id)
      .eq('is_read', false);
  }, [businessId, queryClient, user?.id]);

  const openOrderInvoice = useCallback(
    (orderId: string, notificationId?: string) => {
      setActiveOrderId(orderId);
      if (notificationId) {
        void markAsRead(notificationId);
      }
    },
    [markAsRead]
  );

  const closeOrderInvoice = useCallback(() => {
    setActiveOrderId(null);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const requestBrowserNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return;
    }
    const result = await Notification.requestPermission();
    setBrowserPermission(result);
    if (result === 'granted') {
      setBrowserNotificationsEnabled(true);
      try {
        localStorage.setItem(BROWSER_NOTIF_STORAGE_KEY, 'true');
      } catch {
        // ignore
      }
    }
  }, []);

  const toggleBrowserNotifications = useCallback(() => {
    if (browserPermission !== 'granted') {
      void requestBrowserNotifications();
      return;
    }
    setBrowserNotificationsEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(BROWSER_NOTIF_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [browserPermission, requestBrowserNotifications]);

  // Listen to browser online/offline events
  useEffect(() => {
    const handleOnline = () => {
      setConnectionStatus('reconnecting');
      setReconnectAttempt((n) => n + 1);
    };
    const handleOffline = () => {
      setConnectionStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Subscribe to private Supabase Realtime Broadcast channel
  useEffect(() => {
    if (!businessId || !user?.id || !canViewOrders) {
      setConnectionStatus('offline');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionStatus('offline');
      return;
    }

    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let isDisposed = false;

    setConnectionStatus('reconnecting');
    const topic = `business:${businessId}:orders`;
    const channel = supabase.channel(topic, {
      config: { private: true },
    });

    const invalidateOrderQueries = () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', businessId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-order-counts', businessId] });
      void queryClient.invalidateQueries({ queryKey: ['recent-orders', businessId] });
      void queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
    };

    channel.on('broadcast', { event: 'order_created' }, async (msg) => {
      const payload = (msg.payload ?? {}) as BroadcastPayload;
      if (!payload.order_id || payload.business_id !== businessId) return;

      const dedupeKey = payload.event_id ?? `order_created:${payload.order_id}`;
      if (seenEventsRef.current.has(dedupeKey)) return;
      seenEventsRef.current.add(dedupeKey);
      if (seenEventsRef.current.size > 200) {
        const first = seenEventsRef.current.values().next().value;
        if (first) seenEventsRef.current.delete(first);
      }

      invalidateOrderQueries();

      // Actor does not receive notification for their own order
      if (payload.actor_user_id && payload.actor_user_id === user.id) {
        return;
      }

      // Refresh persisted notifications
      void queryClient.invalidateQueries({ queryKey: ['notifications', businessId, user.id] });

      // Fetch order details via RLS-protected query
      const { data: orderData } = await supabase
        .from('orders')
        .select('id, order_number, order_type, total_amount, created_at, customer_id, created_by')
        .eq('id', payload.order_id)
        .eq('business_id', businessId)
        .single();

      if (!orderData) return;

      let customerName = 'Umum';
      if (orderData.customer_id) {
        const { data: cust } = await supabase
          .from('customers')
          .select('name')
          .eq('id', orderData.customer_id)
          .single();
        if (cust?.name) customerName = cust.name;
      }

      let actorName = 'Staff';
      if (orderData.created_by) {
        const { data: actorProf } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', orderData.created_by)
          .single();
        if (actorProf?.full_name) actorName = actorProf.full_name;
      }

      const { data: notifRow } = await supabase
        .from('notifications')
        .select('id')
        .eq('business_id', businessId)
        .eq('recipient_user_id', user.id)
        .eq('order_id', orderData.id)
        .eq('notification_type', 'order_created')
        .maybeSingle();

      const toast: OrderToast = {
        id: dedupeKey,
        orderId: orderData.id,
        notificationId: notifRow?.id,
        title: 'Pesanan Baru!',
        orderNumber: orderData.order_number,
        customerName,
        orderTypeLabel: formatOrderTypeLabel(orderData.order_type),
        totalFormatted: formatIDR(orderData.total_amount),
        actorName,
        timeFormatted: formatTimeShort(orderData.created_at),
      };

      setToasts((prev) => [toast, ...prev].slice(0, 4));
      setTimeout(() => {
        dismissToast(toast.id);
      }, 9000);

      if (soundEnabledRef.current) {
        playNotificationChime();
      }

      if (
        typeof document !== 'undefined' &&
        document.hidden &&
        browserEnabledRef.current &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        const sysNotif = new Notification(toast.title, {
          body: `${toast.orderNumber} • ${toast.customerName} (${toast.orderTypeLabel}) • ${toast.totalFormatted} • Oleh ${toast.actorName}`,
          tag: `order-${orderData.id}`,
        });
        sysNotif.onclick = () => {
          window.focus();
          openOrderInvoice(orderData.id, notifRow?.id);
          sysNotif.close();
        };
      }
    });

    channel.on('broadcast', { event: 'order_status_changed' }, (msg) => {
      const payload = (msg.payload ?? {}) as BroadcastPayload;
      if (payload.business_id !== businessId) return;
      invalidateOrderQueries();
    });

    channel.subscribe((status) => {
      if (isDisposed) return;
      if (status === 'SUBSCRIBED') {
        setConnectionStatus('live');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setConnectionStatus(navigator.onLine ? 'reconnecting' : 'offline');
        if (!reconnectTimer && navigator.onLine) {
          reconnectTimer = setTimeout(() => {
            if (!isDisposed) {
              setReconnectAttempt((n) => n + 1);
            }
          }, 3000);
        }
      } else if (status === 'CLOSED') {
        setConnectionStatus(navigator.onLine ? 'reconnecting' : 'offline');
      }
    });

    return () => {
      isDisposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      void supabase.removeChannel(channel);
    };
  }, [businessId, canViewOrders, dismissToast, openOrderInvoice, queryClient, reconnectAttempt, user?.id]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isLoadingNotifications,
        connectionStatus,
        soundEnabled,
        toggleSound,
        browserNotificationsEnabled,
        browserPermission,
        requestBrowserNotifications,
        toggleBrowserNotifications,
        markAsRead,
        markAllAsRead,
        toasts,
        dismissToast,
        activeOrderId,
        openOrderInvoice,
        closeOrderInvoice,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within NotificationProvider');
  }
  return ctx;
}
