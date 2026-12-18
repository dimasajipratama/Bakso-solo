import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * In-memory model of the shared shift & cash invariants enforced by
 * supabase/migrations/00020_shared_shift_and_cash.sql.
 */
interface SharedShift {
  id: string;
  business_id: string;
  pic_user_id: string;
  operational_date: string;
  status: 'open' | 'closed';
  opening_cash: number;
  cash_in_total: number;
  cash_out_total: number;
  expected_cash: number;
  physical_cash_count: number | null;
  discrepancy: number | null;
  closed_by: string | null;
}

interface CashMovement {
  cash_session_id: string;
  movement_type: 'order_cash' | 'expense_cash';
  amount: number;
  created_by: string;
}

class SharedShiftEngine {
  shifts: SharedShift[] = [];
  movements: CashMovement[] = [];

  openShift(businessId: string, userId: string, openingCash: number, operationalDate: string): SharedShift {
    if (openingCash < 0) {
      throw new Error('Opening cash cannot be negative.');
    }
    const existingOpen = this.shifts.find(
      (s) => s.business_id === businessId && s.status === 'open'
    );
    if (existingOpen) {
      if (existingOpen.operational_date < operationalDate) {
        throw new Error(
          `Shift tanggal ${existingOpen.operational_date} masih aktif dan belum ditutup.`
        );
      }
      throw new Error('Shift kasir untuk bisnis ini sudah aktif.');
    }

    const shift: SharedShift = {
      id: `shift-${this.shifts.length + 1}`,
      business_id: businessId,
      pic_user_id: userId,
      operational_date: operationalDate,
      status: 'open',
      opening_cash: openingCash,
      cash_in_total: 0,
      cash_out_total: 0,
      expected_cash: openingCash,
      physical_cash_count: null,
      discrepancy: null,
      closed_by: null,
    };
    this.shifts.push(shift);
    return shift;
  }

  getActiveShift(businessId: string): SharedShift | undefined {
    return this.shifts.find((s) => s.business_id === businessId && s.status === 'open');
  }

  recordCashPayment(businessId: string, userId: string, amount: number, method: 'cash' | 'qris' | 'bank_transfer') {
    if (method !== 'cash') return;
    const active = this.getActiveShift(businessId);
    if (!active) {
      throw new Error('An open cash shift is required to accept cash payments.');
    }
    active.cash_in_total += amount;
    active.expected_cash = active.opening_cash + active.cash_in_total - active.cash_out_total;
    this.movements.push({
      cash_session_id: active.id,
      movement_type: 'order_cash',
      amount,
      created_by: userId,
    });
  }

  recordCashExpense(businessId: string, userId: string, amount: number) {
    const active = this.getActiveShift(businessId);
    if (!active) {
      throw new Error('Tidak ada shift kas aktif.');
    }
    active.cash_out_total += amount;
    active.expected_cash = active.opening_cash + active.cash_in_total - active.cash_out_total;
    this.movements.push({
      cash_session_id: active.id,
      movement_type: 'expense_cash',
      amount,
      created_by: userId,
    });
  }

  closeShift(businessId: string, sessionId: string, userId: string, physicalCount: number) {
    const shift = this.shifts.find((s) => s.id === sessionId && s.business_id === businessId);
    if (!shift) throw new Error('Shift not found.');
    if (shift.status === 'closed') throw new Error('Shift is already closed.');

    shift.status = 'closed';
    shift.expected_cash = shift.opening_cash + shift.cash_in_total - shift.cash_out_total;
    shift.physical_cash_count = physicalCount;
    shift.discrepancy = physicalCount - shift.expected_cash;
    shift.closed_by = userId;
  }
}

describe('Shared Shift & Cash invariants', () => {
  it('1 & 2: Owner or Admin opens shift, other accounts automatically follow the same active shift', () => {
    const engine = new SharedShiftEngine();
    const ownerShift = engine.openShift('biz-1', 'owner-1', 500_000, '2026-12-18');

    expect(engine.getActiveShift('biz-1')?.id).toBe(ownerShift.id);
    expect(engine.getActiveShift('biz-1')?.pic_user_id).toBe('owner-1');
  });

  it('3 & 9: Prevents duplicate active shifts for the same business_id and operational period', () => {
    const engine = new SharedShiftEngine();
    engine.openShift('biz-1', 'owner-1', 500_000, '2026-12-18');

    expect(() => engine.openShift('biz-1', 'admin-1', 500_000, '2026-12-18')).toThrow(
      'Shift kasir untuk bisnis ini sudah aktif.'
    );
    expect(engine.shifts.filter((s) => s.business_id === 'biz-1' && s.status === 'open')).toHaveLength(1);
  });

  it('4 & 5: Multiple accounts record cash transactions into shared shift with actor audit trail and excludes QRIS/transfer', () => {
    const engine = new SharedShiftEngine();
    const shift = engine.openShift('biz-1', 'owner-1', 500_000, '2026-12-18');

    engine.recordCashPayment('biz-1', 'admin-1', 100_000, 'cash');
    engine.recordCashPayment('biz-1', 'pic-1', 75_000, 'qris');
    engine.recordCashExpense('biz-1', 'pic-1', 20_000);

    expect(shift.expected_cash).toBe(580_000);
    expect(engine.movements).toEqual([
      { cash_session_id: shift.id, movement_type: 'order_cash', amount: 100_000, created_by: 'admin-1' },
      { cash_session_id: shift.id, movement_type: 'expense_cash', amount: 20_000, created_by: 'pic-1' },
    ]);
  });

  it('6 & 7: One account closes shift (all see closed), and opener logout does not auto-close', () => {
    const engine = new SharedShiftEngine();
    const shift = engine.openShift('biz-1', 'owner-1', 500_000, '2026-12-18');

    // Simulating owner logout: no closeShift called, shift remains open
    expect(engine.getActiveShift('biz-1')?.status).toBe('open');

    engine.closeShift('biz-1', shift.id, 'admin-1', 500_000);
    expect(shift.status).toBe('closed');
    expect(shift.closed_by).toBe('admin-1');
    expect(engine.getActiveShift('biz-1')).toBeUndefined();
  });

  it('8: Day rollover blocks opening new day shift until previous day shift is closed, preserving history', () => {
    const engine = new SharedShiftEngine();
    const day1 = engine.openShift('biz-1', 'owner-1', 500_000, '2026-12-18');

    expect(() => engine.openShift('biz-1', 'admin-1', 300_000, '2026-12-19')).toThrow(
      'Shift tanggal 2026-12-18 masih aktif dan belum ditutup.'
    );

    engine.closeShift('biz-1', day1.id, 'admin-1', 500_000);
    const day2 = engine.openShift('biz-1', 'pic-1', 300_000, '2026-12-19');

    expect(day2.operational_date).toBe('2026-12-19');
    expect(engine.shifts).toHaveLength(2);
    expect(day1.status).toBe('closed');
  });

  it('Migration 00020 enforces per-business unique open shift index and Asia/Jakarta operational_date', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/00020_shared_shift_and_cash.sql'),
      'utf8'
    );
    expect(sql).toContain('idx_one_active_shift_per_business');
    expect(sql).toContain("AT TIME ZONE 'Asia/Jakarta'");
    expect(sql).toContain('WHERE business_id = p_business_id AND status = \'open\'');
  });
});
