import { describe, it, expect } from 'vitest';
import { formatIDR, generateIdempotencyKey } from '@/lib/format';

describe('Business Logic & Formatting Invariants', () => {
  it('formats IDR currency without decimals', () => {
    expect(formatIDR(25000)).toContain('25.000');
    expect(formatIDR(0)).toContain('0');
  });

  it('generates unique idempotency keys', () => {
    const k1 = generateIdempotencyKey('PAY');
    const k2 = generateIdempotencyKey('PAY');
    expect(k1).not.toBe(k2);
    expect(k1.startsWith('PAY-')).toBe(true);
  });

  it('validates expected cash formula: Opening + CashIn - CashOut', () => {
    const opening = 200000;
    const cashIn = 450000;
    const cashOut = 50000;
    const expected = opening + cashIn - cashOut;
    const physical = 595000;
    const discrepancy = physical - expected;
    expect(expected).toBe(600000);
    expect(discrepancy).toBe(-5000);
  });

  it('validates Moving Weighted Average cost calculation', () => {
    const curQty = 10;
    const curAvg = 50000;
    const addQty = 10;
    const addCost = 600000; // 60,000 per unit
    const newQty = curQty + addQty;
    const newAvg = ((curQty * curAvg) + addCost) / newQty;
    expect(newQty).toBe(20);
    expect(newAvg).toBe(55000);
  });
});
