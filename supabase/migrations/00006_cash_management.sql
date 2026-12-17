-- 00006_cash_management.sql
-- Cash Sessions (Shifts) & Cash Movements

CREATE TABLE public.cash_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  pic_user_id UUID NOT NULL REFERENCES public.profiles(id),
  status public.cash_session_status NOT NULL DEFAULT 'open',
  opening_cash NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
  cash_in_total NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (cash_in_total >= 0),
  cash_out_total NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (cash_out_total >= 0),
  expected_cash NUMERIC(18, 2) NOT NULL DEFAULT 0,
  physical_cash_count NUMERIC(18, 2),
  discrepancy NUMERIC(18, 2),
  notes TEXT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ,
  closed_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, id)
);

-- Partial unique index: 1 active shift per PIC per business
CREATE UNIQUE INDEX idx_one_active_shift_per_pic
  ON public.cash_sessions(business_id, pic_user_id)
  WHERE status = 'open';

CREATE TRIGGER trg_cash_sessions_updated_at
  BEFORE UPDATE ON public.cash_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.cash_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  cash_session_id UUID NOT NULL,
  movement_type public.cash_movement_type NOT NULL,
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  reference_type TEXT,
  reference_id UUID,
  idempotency_key TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, idempotency_key),
  FOREIGN KEY (business_id, cash_session_id) REFERENCES public.cash_sessions(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_cash_movements_session ON public.cash_movements(business_id, cash_session_id, created_at DESC);
