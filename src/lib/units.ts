export interface UnitOption {
  id: string;
  code: string;
  name: string;
  dimension?: string;
  is_base?: boolean;
}

export interface UnitConversion {
  from_unit_id: string;
  to_unit_id: string;
  multiplier: number;
}

export const BASE_UNIT_CODES = ['g', 'ml', 'pcs'] as const;

export function isBaseUnit(unit: Pick<UnitOption, 'code' | 'is_base'>): boolean {
  if (typeof unit.is_base === 'boolean') {
    return unit.is_base;
  }
  return (BASE_UNIT_CODES as readonly string[]).includes(unit.code.toLowerCase());
}

export function getConversionMultiplier(
  fromUnitId: string,
  baseUnitId: string,
  conversions: UnitConversion[],
): number {
  if (fromUnitId === baseUnitId) {
    return 1;
  }

  const direct = conversions.find(
    (c) => c.from_unit_id === fromUnitId && c.to_unit_id === baseUnitId,
  );
  if (direct && Number(direct.multiplier) > 0) {
    return Number(direct.multiplier);
  }

  const reverse = conversions.find(
    (c) => c.from_unit_id === baseUnitId && c.to_unit_id === fromUnitId,
  );
  if (reverse && Number(reverse.multiplier) > 0) {
    return 1 / Number(reverse.multiplier);
  }

  throw new Error(
    'Konversi satuan tidak ditemukan. Pastikan satuan pembelian sesuai dengan satuan dasar bahan.',
  );
}

export function convertQuantityToBase(
  quantity: number,
  fromUnitId: string,
  baseUnitId: string,
  conversions: UnitConversion[],
): number {
  const multiplier = getConversionMultiplier(fromUnitId, baseUnitId, conversions);
  return Number((quantity * multiplier).toFixed(4));
}

export function convertUnitCostToBase(
  unitCostPerPurchaseUnit: number,
  multiplier: number,
): number {
  if (multiplier <= 0) {
    throw new Error('Multiplier konversi harus lebih besar dari 0.');
  }
  return Number((unitCostPerPurchaseUnit / multiplier).toFixed(4));
}
