-- 00014_sudden_expense_and_void.sql
-- Sudden Expense ("Pengeluaran Mendadak") + Shift Cash Deduction + Edit & Void with Audit

ALTER TABLE public.financial_transactions
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
  ADD COLUMN IF NOT EXISTS is_sudden_expense BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS item_name TEXT,
  ADD COLUMN IF NOT EXISTS vendor_name TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS cash_session_id UUID,
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS void_reason TEXT,
  ADD COLUMN IF NOT EXISTS reversal_journal_entry_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_financial_tx_cash_session'
  ) THEN
    ALTER TABLE public.financial_transactions
      ADD CONSTRAINT fk_financial_tx_cash_session
      FOREIGN KEY (business_id, cash_session_id)
      REFERENCES public.cash_sessions(business_id, id) ON DELETE SET NULL;
  END IF;
END $$;

-- Record Sudden Expense Atomic
CREATE OR REPLACE FUNCTION public.record_sudden_expense_atomic(
  p_business_id UUID,
  p_item_name TEXT,
  p_amount NUMERIC(18, 2),
  p_vendor_name TEXT DEFAULT NULL,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_notes TEXT DEFAULT NULL,
  p_tx_date DATE DEFAULT CURRENT_DATE,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_id UUID;
  v_tx_id UUID;
  v_tx_number TEXT;
  v_category_id UUID;
  v_cat_acct UUID;
  v_pay_acct UUID;
  v_journal_id UUID;
  v_session_id UUID;
  v_description TEXT;
BEGIN
  IF NOT public.has_permission(p_business_id, 'finance.create') THEN
    RAISE EXCEPTION 'Permission denied: finance.create';
  END IF;

  IF p_item_name IS NULL OR trim(p_item_name) = '' THEN
    RAISE EXCEPTION 'Nama bahan/barang wajib diisi.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Jumlah pengeluaran harus lebih dari 0.';
  END IF;

  IF p_payment_method NOT IN ('cash', 'bank_transfer') THEN
    RAISE EXCEPTION 'Metode pembayaran harus Tunai (cash) atau Transfer (bank_transfer).';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id FROM public.financial_transactions
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN RETURN v_existing_id; END IF;
  END IF;

  -- Find or create 'Pengeluaran Mendadak' expense category
  SELECT id, account_id INTO v_category_id, v_cat_acct
  FROM public.financial_categories
  WHERE business_id = p_business_id AND tx_type = 'expense' AND name = 'Pengeluaran Mendadak'
  LIMIT 1;

  IF v_category_id IS NULL THEN
    v_cat_acct := COALESCE(
      public.get_system_account_id(p_business_id, 'OPEX'),
      (SELECT id FROM public.accounts WHERE business_id = p_business_id AND account_type = 'expense' AND is_active = TRUE ORDER BY code LIMIT 1)
    );
    IF v_cat_acct IS NULL THEN
      RAISE EXCEPTION 'Akun beban (expense) tidak ditemukan pada chart of accounts.';
    END IF;

    INSERT INTO public.financial_categories (business_id, name, tx_type, account_id)
    VALUES (p_business_id, 'Pengeluaran Mendadak', 'expense', v_cat_acct)
    ON CONFLICT (business_id, name, tx_type) DO UPDATE SET is_active = TRUE
    RETURNING id, account_id INTO v_category_id, v_cat_acct;
  END IF;

  v_description := trim(p_item_name)
    || CASE WHEN p_vendor_name IS NOT NULL AND trim(p_vendor_name) <> '' THEN ' (' || trim(p_vendor_name) || ')' ELSE '' END
    || CASE WHEN p_notes IS NOT NULL AND trim(p_notes) <> '' THEN ' - ' || trim(p_notes) ELSE '' END;

  -- If cash, require active shift and deduct expected_cash
  IF p_payment_method = 'cash' THEN
    SELECT id INTO v_session_id
    FROM public.cash_sessions
    WHERE business_id = p_business_id AND status = 'open' AND pic_user_id = auth.uid()
    LIMIT 1;

    IF v_session_id IS NULL THEN
      SELECT id INTO v_session_id
      FROM public.cash_sessions
      WHERE business_id = p_business_id AND status = 'open'
      ORDER BY opened_at DESC
      LIMIT 1;
    END IF;

    IF v_session_id IS NULL THEN
      RAISE EXCEPTION 'Tidak ada shift kas aktif. Buka shift terlebih dahulu untuk mencatat pengeluaran tunai.';
    END IF;
  END IF;

  v_pay_acct := CASE p_payment_method
    WHEN 'cash' THEN public.get_system_account_id(p_business_id, 'CASH')
    WHEN 'bank_transfer' THEN public.get_system_account_id(p_business_id, 'BANK')
  END;

  v_tx_number := 'EXP-' || to_char(NOW(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::TEXT, 1, 4);

  IF v_pay_acct IS NOT NULL THEN
    v_journal_id := public.create_and_post_system_journal(
      p_business_id, p_tx_date, v_description, 'financial_tx', NULL,
      jsonb_build_array(
        jsonb_build_object('account_id', v_cat_acct, 'debit', p_amount, 'credit', 0, 'description', v_description),
        jsonb_build_object('account_id', v_pay_acct, 'debit', 0, 'credit', p_amount, 'description', 'Pengeluaran mendadak (' || p_payment_method::TEXT || ')')
      )
    );
  END IF;

  INSERT INTO public.financial_transactions (
    business_id, tx_number, tx_type, category_id, payment_method, amount, tx_date,
    description, is_sudden_expense, item_name, vendor_name, notes, cash_session_id,
    journal_entry_id, idempotency_key, created_by
  )
  VALUES (
    p_business_id, v_tx_number, 'expense', v_category_id, p_payment_method, p_amount, p_tx_date,
    v_description, TRUE, trim(p_item_name), NULLIF(trim(p_vendor_name), ''), NULLIF(trim(p_notes), ''), v_session_id,
    v_journal_id, p_idempotency_key, auth.uid()
  )
  RETURNING id INTO v_tx_id;

  IF p_payment_method = 'cash' AND v_session_id IS NOT NULL THEN
    UPDATE public.cash_sessions
    SET cash_out_total = cash_out_total + p_amount,
        expected_cash = expected_cash - p_amount
    WHERE id = v_session_id;

    INSERT INTO public.cash_movements (
      business_id, cash_session_id, movement_type, amount, description, reference_type, reference_id, created_by
    )
    VALUES (
      p_business_id, v_session_id, 'expense', p_amount, 'Pengeluaran mendadak: ' || v_description, 'financial_transaction', v_tx_id, auth.uid()
    );
  END IF;

  PERFORM public.write_audit_log(
    p_business_id,
    'finance.create',
    'financial_transaction',
    v_tx_id,
    NULL,
    jsonb_build_object(
      'tx_number', v_tx_number,
      'is_sudden_expense', TRUE,
      'item_name', trim(p_item_name),
      'vendor_name', NULLIF(trim(p_vendor_name), ''),
      'payment_method', p_payment_method,
      'amount', p_amount,
      'tx_date', p_tx_date
    )
  );

  RETURN v_tx_id;
END;
$$;

-- Void Financial Transaction Atomic (with Reversal Journal & Cash Shift Reversal)
CREATE OR REPLACE FUNCTION public.void_financial_transaction_atomic(
  p_business_id UUID,
  p_tx_id UUID,
  p_reason TEXT DEFAULT 'Dibatalkan oleh pengguna'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx RECORD;
  v_rev_lines JSONB := '[]'::JSONB;
  v_line RECORD;
  v_rev_journal_id UUID;
  v_session_status public.cash_session_status;
BEGIN
  IF NOT public.has_permission(p_business_id, 'finance.delete') THEN
    RAISE EXCEPTION 'Permission denied: finance.delete';
  END IF;

  SELECT * INTO v_tx
  FROM public.financial_transactions
  WHERE id = p_tx_id AND business_id = p_business_id
  FOR UPDATE;

  IF v_tx IS NULL THEN
    RAISE EXCEPTION 'Transaksi keuangan tidak ditemukan.';
  END IF;

  IF v_tx.status = 'voided' THEN
    RAISE EXCEPTION 'Transaksi sudah dibatalkan sebelumnya.';
  END IF;

  -- Post reversal journal entry if original journal exists
  IF v_tx.journal_entry_id IS NOT NULL THEN
    FOR v_line IN
      SELECT account_id, debit, credit, description
      FROM public.journal_lines
      WHERE journal_entry_id = v_tx.journal_entry_id
    LOOP
      v_rev_lines := v_rev_lines || jsonb_build_array(
        jsonb_build_object(
          'account_id', v_line.account_id,
          'debit', v_line.credit,
          'credit', v_line.debit,
          'description', 'Reversal: ' || COALESCE(v_line.description, v_tx.description)
        )
      );
    END LOOP;

    IF jsonb_array_length(v_rev_lines) > 0 THEN
      v_rev_journal_id := public.create_and_post_system_journal(
        p_business_id,
        CURRENT_DATE,
        'Pembatalan ' || v_tx.tx_number || ': ' || COALESCE(NULLIF(trim(p_reason), ''), v_tx.description),
        'financial_tx_void',
        v_tx.id,
        v_rev_lines
      );
    END IF;
  END IF;

  -- Reverse cash movement if linked to an open shift
  IF v_tx.payment_method = 'cash' AND v_tx.cash_session_id IS NOT NULL THEN
    SELECT status INTO v_session_status
    FROM public.cash_sessions
    WHERE id = v_tx.cash_session_id;

    IF v_session_status = 'open' THEN
      UPDATE public.cash_sessions
      SET cash_out_total = GREATEST(0, cash_out_total - v_tx.amount),
          expected_cash = expected_cash + v_tx.amount
      WHERE id = v_tx.cash_session_id;

      INSERT INTO public.cash_movements (
        business_id, cash_session_id, movement_type, amount, description, reference_type, reference_id, created_by
      )
      VALUES (
        p_business_id, v_tx.cash_session_id, 'cash_in', v_tx.amount,
        'Pembatalan pengeluaran (' || v_tx.tx_number || '): ' || v_tx.description,
        'financial_transaction_void', v_tx.id, auth.uid()
      );
    END IF;
  END IF;

  UPDATE public.financial_transactions
  SET status = 'voided',
      voided_at = NOW(),
      voided_by = auth.uid(),
      void_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Dibatalkan'),
      reversal_journal_entry_id = v_rev_journal_id
  WHERE id = v_tx.id;

  PERFORM public.write_audit_log(
    p_business_id,
    'finance.delete',
    'financial_transaction',
    v_tx.id,
    jsonb_build_object('status', v_tx.status, 'amount', v_tx.amount, 'payment_method', v_tx.payment_method),
    jsonb_build_object('status', 'voided', 'void_reason', p_reason, 'reversal_journal_entry_id', v_rev_journal_id)
  );
END;
$$;

-- Update Sudden Expense Atomic (voids/reverses old journal if amount/method/date changed, posts new, logs audit)
CREATE OR REPLACE FUNCTION public.update_sudden_expense_atomic(
  p_business_id UUID,
  p_tx_id UUID,
  p_item_name TEXT,
  p_amount NUMERIC(18, 2),
  p_vendor_name TEXT DEFAULT NULL,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_notes TEXT DEFAULT NULL,
  p_tx_date DATE DEFAULT CURRENT_DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx RECORD;
  v_new_id UUID;
BEGIN
  IF NOT public.has_permission(p_business_id, 'finance.create') THEN
    RAISE EXCEPTION 'Permission denied: finance.create';
  END IF;

  SELECT * INTO v_tx
  FROM public.financial_transactions
  WHERE id = p_tx_id AND business_id = p_business_id
  FOR UPDATE;

  IF v_tx IS NULL THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.';
  END IF;

  IF v_tx.status = 'voided' THEN
    RAISE EXCEPTION 'Transaksi yang sudah dibatalkan tidak dapat diubah.';
  END IF;

  -- Void the old transaction (creates reversal journal & restores cash shift if open)
  PERFORM public.void_financial_transaction_atomic(p_business_id, p_tx_id, 'Diubah/diedit ke transaksi baru');

  -- Record the updated sudden expense
  v_new_id := public.record_sudden_expense_atomic(
    p_business_id,
    p_item_name,
    p_amount,
    p_vendor_name,
    p_payment_method,
    p_notes,
    p_tx_date,
    NULL
  );

  PERFORM public.write_audit_log(
    p_business_id,
    'finance.update',
    'financial_transaction',
    v_new_id,
    jsonb_build_object('replaced_tx_id', p_tx_id, 'old_amount', v_tx.amount, 'old_payment_method', v_tx.payment_method),
    jsonb_build_object('new_tx_id', v_new_id, 'new_amount', p_amount, 'new_payment_method', p_payment_method)
  );

  RETURN v_new_id;
END;
$$;
