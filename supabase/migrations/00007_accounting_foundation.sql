-- 00007_accounting_foundation.sql
-- Chart of Accounts, Accounting Periods, Journal Entries, Journal Lines, Immutability & Balance Triggers

CREATE TABLE public.accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  account_type public.account_type NOT NULL,
  normal_balance public.normal_balance NOT NULL,
  system_code TEXT, -- e.g. 'CASH', 'BANK', 'QRIS_CLEARING', 'INVENTORY', 'AP', 'CUSTOMER_ADVANCE', 'REVENUE', 'COGS', 'OWNER_EQUITY'
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, code),
  UNIQUE (business_id, system_code),
  UNIQUE (business_id, id)
);

CREATE TRIGGER trg_accounts_updated_at
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status public.period_status NOT NULL DEFAULT 'open',
  closed_by UUID REFERENCES public.profiles(id),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, start_date, end_date),
  UNIQUE (business_id, id),
  CHECK (end_date >= start_date)
);

CREATE TABLE public.journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  journal_number TEXT NOT NULL,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  period_id UUID,
  description TEXT NOT NULL,
  reference_type TEXT,
  reference_id UUID,
  status public.journal_status NOT NULL DEFAULT 'draft',
  total_debit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_debit >= 0),
  total_credit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_credit >= 0),
  reversed_by_journal_id UUID,
  idempotency_key TEXT,
  created_by UUID REFERENCES public.profiles(id),
  posted_by UUID REFERENCES public.profiles(id),
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, journal_number),
  UNIQUE (business_id, idempotency_key),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, period_id) REFERENCES public.accounting_periods(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_journal_entries_business_date ON public.journal_entries(business_id, entry_date DESC);

CREATE TRIGGER trg_journal_entries_updated_at
  BEFORE UPDATE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  journal_entry_id UUID NOT NULL,
  account_id UUID NOT NULL,
  description TEXT,
  debit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)),
  FOREIGN KEY (business_id, journal_entry_id) REFERENCES public.journal_entries(business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, account_id) REFERENCES public.accounts(business_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_journal_lines_account ON public.journal_lines(business_id, account_id);

-- Trigger: Prevent modifying a posted or reversed journal entry (except setting status to 'reversed' and reversed_by_journal_id)
CREATE OR REPLACE FUNCTION public.prevent_posted_journal_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'posted' THEN
    IF NEW.status = 'reversed' AND NEW.reversed_by_journal_id IS NOT NULL
       AND NEW.total_debit = OLD.total_debit
       AND NEW.total_credit = OLD.total_credit
       AND NEW.entry_date = OLD.entry_date
       AND NEW.description = OLD.description THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Posted journal entry % cannot be modified; use reversal journal instead.', OLD.journal_number;
  END IF;
  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'Reversed journal entry % is immutable.', OLD.journal_number;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_prevent_posted_journal_mutation
  BEFORE UPDATE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_posted_journal_mutation();

-- Trigger: Prevent modifying journal lines of a posted/reversed journal
CREATE OR REPLACE FUNCTION public.prevent_posted_journal_line_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status public.journal_status;
BEGIN
  SELECT status INTO v_status
  FROM public.journal_entries
  WHERE id = COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);

  IF v_status IN ('posted', 'reversed') THEN
    RAISE EXCEPTION 'Cannot modify lines of a posted or reversed journal entry.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_prevent_posted_journal_line_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON public.journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.prevent_posted_journal_line_mutation();
