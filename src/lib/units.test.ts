import { describe, expect, it } from 'vitest';
import {
  convertQuantityToBase,
  convertUnitCostToBase,
  getConversionMultiplier,
  isBaseUnit,
  type UnitConversion,
} from './units';

const conversions: UnitConversion[] = [
  { from_unit_id: 'kg-id', to_unit_id: 'g-id', multiplier: 1000 },
  { from_unit_id: 'l-id', to_unit_id: 'ml-id', multiplier: 1000 },
];

describe('units helper', () => {
  it('filters base units to g, ml, and pcs', () => {
    expect(isBaseUnit({ code: 'g', is_base: true })).toBe(true);
    expect(isBaseUnit({ code: 'ml', is_base: true })).toBe(true);
    expect(isBaseUnit({ code: 'pcs', is_base: true })).toBe(true);
    expect(isBaseUnit({ code: 'kg', is_base: false })).toBe(false);
    expect(isBaseUnit({ code: 'l', is_base: false })).toBe(false);
  });

  it('converts 1 kg to 1000 g', () => {
    expect(convertQuantityToBase(1, 'kg-id', 'g-id', conversions)).toBe(1000);
    expect(convertQuantityToBase(2.5, 'kg-id', 'g-id', conversions)).toBe(2500);
  });

  it('converts 1 liter to 1000 ml', () => {
    expect(convertQuantityToBase(1, 'l-id', 'ml-id', conversions)).toBe(1000);
  });

  it('keeps pcs as 1:1', () => {
    expect(convertQuantityToBase(100, 'pcs-id', 'pcs-id', conversions)).toBe(100);
  });

  it('converts unit cost from purchase unit to base unit', () => {
    const multiplier = getConversionMultiplier('kg-id', 'g-id', conversions);
    expect(multiplier).toBe(1000);
    expect(convertUnitCostToBase(12000, multiplier)).toBe(12);
  });

  it('throws error for incompatible unit conversion', () => {
    expect(() =>
      convertQuantityToBase(1, 'l-id', 'g-id', conversions),
    ).toThrow(/Konversi satuan tidak ditemukan/);
  });
});
