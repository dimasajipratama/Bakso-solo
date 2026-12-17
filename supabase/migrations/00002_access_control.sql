-- 00002_access_control.sql
-- RBAC + User Permission Override + Security Helper Functions

CREATE TABLE public.business_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'pic',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, user_id)
);

CREATE INDEX idx_business_members_user ON public.business_members(user_id);
CREATE INDEX idx_business_members_business ON public.business_members(business_id);

CREATE TRIGGER trg_business_members_updated_at
  BEFORE UPDATE ON public.business_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Granular permissions catalog
CREATE TABLE public.permissions (
  key TEXT PRIMARY KEY,
  module TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Default role -> permission mapping
CREATE TABLE public.role_permissions (
  role public.app_role NOT NULL,
  permission_key TEXT NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role, permission_key)
);

-- Per-user permission overrides (deny takes precedence)
CREATE TABLE public.user_permission_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  effect public.permission_effect NOT NULL,
  reason TEXT,
  granted_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, user_id, permission_key)
);

CREATE TRIGGER trg_user_permission_overrides_updated_at
  BEFORE UPDATE ON public.user_permission_overrides
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper: Check if current auth.uid() is an active member of p_business_id
CREATE OR REPLACE FUNCTION public.is_active_member(p_business_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_members bm
    JOIN public.profiles p ON p.id = bm.user_id
    WHERE bm.business_id = p_business_id
      AND bm.user_id = auth.uid()
      AND bm.is_active = TRUE
      AND p.is_active = TRUE
  );
$$;

-- Helper: Get current user's role in p_business_id
CREATE OR REPLACE FUNCTION public.get_user_role(p_business_id UUID)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT bm.role
  FROM public.business_members bm
  WHERE bm.business_id = p_business_id
    AND bm.user_id = auth.uid()
    AND bm.is_active = TRUE
  LIMIT 1;
$$;

-- Helper: Check granular permission (Deny by default; explicit deny overrides all; owner has full access unless explicitly denied)
CREATE OR REPLACE FUNCTION public.has_permission(p_business_id UUID, p_permission_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_override public.permission_effect;
  v_role_allowed BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT bm.role INTO v_role
  FROM public.business_members bm
  JOIN public.profiles p ON p.id = bm.user_id
  WHERE bm.business_id = p_business_id
    AND bm.user_id = auth.uid()
    AND bm.is_active = TRUE
    AND p.is_active = TRUE;

  IF v_role IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Check explicit user override first
  SELECT upo.effect INTO v_override
  FROM public.user_permission_overrides upo
  WHERE upo.business_id = p_business_id
    AND upo.user_id = auth.uid()
    AND upo.permission_key = p_permission_key;

  IF v_override = 'deny' THEN
    RETURN FALSE;
  END IF;

  IF v_override = 'allow' THEN
    RETURN TRUE;
  END IF;

  -- Owner has full access by default
  IF v_role = 'owner' THEN
    RETURN TRUE;
  END IF;

  -- Check role_permissions
  SELECT EXISTS (
    SELECT 1
    FROM public.role_permissions rp
    WHERE rp.role = v_role
      AND rp.permission_key = p_permission_key
  ) INTO v_role_allowed;

  RETURN COALESCE(v_role_allowed, FALSE);
END;
$$;
