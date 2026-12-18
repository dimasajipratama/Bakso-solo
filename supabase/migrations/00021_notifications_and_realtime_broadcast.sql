-- Migration 00021: Notifications table, RLS, and Supabase Realtime Broadcast triggers

-- 1. Notifications table
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL DEFAULT 'order_created',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_notifications_recipient_order_type UNIQUE (
    business_id,
    recipient_user_id,
    order_id,
    notification_type
  )
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications (business_id, recipient_user_id, is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = auth.uid()
    AND public.has_permission(business_id, 'orders.view')
  );

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    recipient_user_id = auth.uid()
    AND public.has_permission(business_id, 'orders.view')
  )
  WITH CHECK (
    recipient_user_id = auth.uid()
    AND public.has_permission(business_id, 'orders.view')
  );

-- 2. Helper to check if a specific user_id has a permission in a business
CREATE OR REPLACE FUNCTION public.user_has_permission(
  p_business_id UUID,
  p_user_id UUID,
  p_permission_key TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_override public.permission_effect;
  v_has_role_perm BOOLEAN := FALSE;
BEGIN
  SELECT bm.role
    INTO v_role
    FROM public.business_members bm
   WHERE bm.business_id = p_business_id
     AND bm.user_id = p_user_id
     AND bm.is_active = TRUE
   LIMIT 1;

  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT upo.effect
    INTO v_override
    FROM public.user_permission_overrides upo
   WHERE upo.business_id = p_business_id
     AND upo.user_id = p_user_id
     AND upo.permission_key = p_permission_key
   LIMIT 1;

  IF v_override = 'deny' THEN
    RETURN FALSE;
  ELSIF v_override = 'allow' THEN
    RETURN TRUE;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.role_permissions rp
     WHERE rp.role = v_role
       AND rp.permission_key = p_permission_key
  ) INTO v_has_role_perm;

  RETURN v_has_role_perm;
END;
$$;

-- 3. Trigger function for new orders: persist notifications + broadcast minimal payload
CREATE OR REPLACE FUNCTION public.notify_on_order_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name TEXT;
  v_customer_name TEXT;
  v_order_type_label TEXT;
  v_total_formatted TEXT;
  v_title TEXT;
  v_message TEXT;
  v_recipient RECORD;
  v_topic TEXT;
BEGIN
  -- Resolve actor display name
  IF NEW.created_by IS NOT NULL THEN
    SELECT COALESCE(NULLIF(TRIM(p.full_name), ''), 'Staff')
      INTO v_actor_name
      FROM public.profiles p
     WHERE p.id = NEW.created_by;
  END IF;
  v_actor_name := COALESCE(v_actor_name, 'Staff');

  -- Resolve customer name if available
  IF NEW.customer_id IS NOT NULL THEN
    SELECT NULLIF(TRIM(c.name), '')
      INTO v_customer_name
      FROM public.customers c
     WHERE c.id = NEW.customer_id
       AND c.business_id = NEW.business_id;
  END IF;
  v_customer_name := COALESCE(v_customer_name, 'Umum');

  v_order_type_label := CASE COALESCE(NEW.order_type::TEXT, 'dine_in')
    WHEN 'dine_in' THEN 'Dine-in'
    WHEN 'takeaway' THEN 'Takeaway'
    WHEN 'delivery' THEN 'Delivery'
    ELSE INITCAP(REPLACE(COALESCE(NEW.order_type::TEXT, 'dine_in'), '_', ' '))
  END;

  v_total_formatted := 'Rp' || TO_CHAR(COALESCE(NEW.total_amount, 0), 'FM999G999G999G990');
  v_title := 'Pesanan Baru!';
  v_message := FORMAT(
    'Invoice %s • %s • %s • %s • Oleh %s',
    NEW.order_number,
    v_customer_name,
    v_order_type_label,
    v_total_formatted,
    v_actor_name
  );

  -- Insert persisted notification for every eligible active member in the same business_id except actor
  FOR v_recipient IN
    SELECT bm.user_id
      FROM public.business_members bm
     WHERE bm.business_id = NEW.business_id
       AND bm.is_active = TRUE
       AND (NEW.created_by IS NULL OR bm.user_id <> NEW.created_by)
       AND public.user_has_permission(NEW.business_id, bm.user_id, 'orders.view')
  LOOP
    INSERT INTO public.notifications (
      business_id,
      recipient_user_id,
      actor_user_id,
      order_id,
      notification_type,
      title,
      message
    )
    VALUES (
      NEW.business_id,
      v_recipient.user_id,
      NEW.created_by,
      NEW.id,
      'order_created',
      v_title,
      v_message
    )
    ON CONFLICT (business_id, recipient_user_id, order_id, notification_type) DO NOTHING;
  END LOOP;

  -- Broadcast minimal non-sensitive payload to private business channel
  v_topic := 'business:' || NEW.business_id::TEXT || ':orders';
  PERFORM realtime.send(
    jsonb_build_object(
      'event_id', gen_random_uuid(),
      'event_type', 'order_created',
      'order_id', NEW.id,
      'business_id', NEW.business_id,
      'actor_user_id', NEW.created_by
    ),
    'order_created',
    v_topic,
    TRUE
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_notify_created ON public.orders;
CREATE TRIGGER trg_orders_notify_created
  AFTER INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_order_created();

-- 4. Trigger function for order status changes (updates live dashboard only, no notification row)
CREATE OR REPLACE FUNCTION public.broadcast_on_order_status_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_topic TEXT;
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    v_topic := 'business:' || NEW.business_id::TEXT || ':orders';
    PERFORM realtime.send(
      jsonb_build_object(
        'event_id', gen_random_uuid(),
        'event_type', 'order_status_changed',
        'order_id', NEW.id,
        'business_id', NEW.business_id,
        'actor_user_id', auth.uid()
      ),
      'order_status_changed',
      v_topic,
      TRUE
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_broadcast_status ON public.orders;
CREATE TRIGGER trg_orders_broadcast_status
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.broadcast_on_order_status_changed();

-- 5. RLS policy on realtime.messages for private channel authorization
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.tables
     WHERE table_schema = 'realtime'
       AND table_name = 'messages'
  ) THEN
    DROP POLICY IF EXISTS realtime_business_orders_select ON realtime.messages;
    CREATE POLICY realtime_business_orders_select ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        realtime.topic() ~ '^business:[0-9a-fA-F-]{36}:orders$'
        AND public.has_permission(
          SPLIT_PART(realtime.topic(), ':', 2)::UUID,
          'orders.view'
        )
      );
  END IF;
END;
$$;
