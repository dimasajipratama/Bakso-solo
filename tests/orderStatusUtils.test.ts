import { describe, expect, it } from 'vitest';
import {
  formatCountdown,
  formatJakartaTime,
  getOrderStatusLabel,
  getRemainingSeconds,
} from '@/features/orders/orderStatusUtils';

describe('orderStatusUtils', () => {
  it('maps order statuses to Indonesian UI labels', () => {
    expect(getOrderStatusLabel('pending')).toBe('Menunggu Pembayaran');
    expect(getOrderStatusLabel('processing')).toBe('Sedang Diproses');
    expect(getOrderStatusLabel('completed')).toBe('Selesai');
    expect(getOrderStatusLabel('cancelled')).toBe('Dibatalkan');
  });

  it('computes remaining seconds from server processing_started_at', () => {
    const startIso = '2026-12-18T10:00:00.000Z';
    const startMs = new Date(startIso).getTime();

    expect(getRemainingSeconds(startIso, 300, startMs)).toBe(300);
    expect(getRemainingSeconds(startIso, 300, startMs + 1000)).toBe(299);
    expect(getRemainingSeconds(startIso, 300, startMs + 299_500)).toBe(1);
    expect(getRemainingSeconds(startIso, 300, startMs + 300_000)).toBe(0);
    expect(getRemainingSeconds(startIso, 300, startMs + 350_000)).toBe(0);
    expect(getRemainingSeconds(null, 300, startMs)).toBe(0);
  });

  it('formats countdown as MM:SS', () => {
    expect(formatCountdown(300)).toBe('05:00');
    expect(formatCountdown(299)).toBe('04:59');
    expect(formatCountdown(59)).toBe('00:59');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-5)).toBe('00:00');
  });

  it('formats timestamp in Asia/Jakarta timezone', () => {
    const iso = '2026-12-18T10:05:09.000Z';
    // 10:05:09 UTC = 17:05:09 WIB (Asia/Jakarta)
    expect(formatJakartaTime(iso)).toMatch(/17[.:]05[.:]09/);
    expect(formatJakartaTime(null)).toBe('-');
  });
});
