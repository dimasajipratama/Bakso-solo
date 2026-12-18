import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Boxes, Edit2, Plus, SlidersHorizontal } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR } from '@/lib/format';
import { isBaseUnit } from '@/lib/units';
import type { Ingredient } from '@/types/database';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';

interface UnitRow {
  id: string;
  code: string;
  name: string;
  is_base: boolean;
}

export function InventoryPage() {
  const { businessId, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canWriteIngredient = hasPermission('inventory.adjust') || hasPermission('inventory.receive');
  const canAdjustStock = hasPermission('inventory.adjust');

  // Add / Edit Ingredient Modal State
  const [ingredientModalOpen, setIngredientModalOpen] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [minStock, setMinStock] = useState('0');
  const [initialStock, setInitialStock] = useState('0');
  const [unitCost, setUnitCost] = useState('0');
  const [formError, setFormError] = useState('');

  // Adjust Stock Modal State
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);
  const [adjustType, setAdjustType] = useState<'adjustment_in' | 'adjustment_out' | 'waste'>('adjustment_in');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustCost, setAdjustCost] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjustError, setAdjustError] = useState('');

  const { data: ingredients, isLoading } = useQuery({
    queryKey: ['ingredients', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('ingredients')
        .select('*, units(code, name), inventory_balances(quantity_on_hand, average_cost, total_value)')
        .eq('business_id', businessId!)
        .order('name');
      if (error) throw error;
      return data as Ingredient[];
    },
  });

  const { data: units } = useQuery({
    queryKey: ['units', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('units')
        .select('id, code, name, is_base')
        .eq('business_id', businessId!)
        .order('name');
      if (error) throw error;
      return data as UnitRow[];
    },
  });

  const baseUnits = (units ?? []).filter(isBaseUnit);

  const openAddModal = () => {
    setEditingIngredient(null);
    setSku('');
    setName('');
    setBaseUnitId(units?.[0]?.id ?? '');
    setMinStock('0');
    setInitialStock('0');
    setUnitCost('0');
    setFormError('');
    setIngredientModalOpen(true);
  };

  const openEditModal = (ing: Ingredient) => {
    const bal = ing.inventory_balances?.[0];
    setEditingIngredient(ing);
    setSku(ing.sku);
    setName(ing.name);
    setBaseUnitId(ing.base_unit_id);
    setMinStock(String(ing.min_stock ?? 0));
    setInitialStock(String(bal?.quantity_on_hand ?? 0));
    setUnitCost(String(bal?.average_cost ?? 0));
    setFormError('');
    setIngredientModalOpen(true);
  };

  const openAdjustModal = (ing: Ingredient) => {
    const bal = ing.inventory_balances?.[0];
    setAdjustTarget(ing);
    setAdjustType('adjustment_in');
    setAdjustQty('');
    setAdjustCost(String(bal?.average_cost ?? 0));
    setAdjustNotes('');
    setAdjustError('');
    setAdjustModalOpen(true);
  };

  const saveIngredientMutation = useMutation({
    mutationFn: async () => {
      if (!businessId) throw new Error('Business ID tidak ditemukan.');
      if (!sku.trim() || !name.trim() || !baseUnitId) {
        throw new Error('SKU, nama bahan, dan satuan wajib diisi.');
      }
      const parsedMinStock = Number(minStock);
      const parsedInitialStock = Number(initialStock);
      const parsedUnitCost = Number(unitCost);

      if (Number.isNaN(parsedMinStock) || parsedMinStock < 0) {
        throw new Error('Stok minimum harus berupa angka >= 0.');
      }
      if (Number.isNaN(parsedUnitCost) || parsedUnitCost < 0) {
        throw new Error('Harga/modal harus berupa angka >= 0.');
      }

      if (editingIngredient) {
        if (baseUnitId !== editingIngredient.base_unit_id) {
          const [movRes, poRes, recRes] = await Promise.all([
            supabase
              .from('inventory_movements')
              .select('id', { count: 'exact', head: true })
              .eq('business_id', businessId)
              .eq('ingredient_id', editingIngredient.id),
            supabase
              .from('purchase_items')
              .select('id', { count: 'exact', head: true })
              .eq('business_id', businessId)
              .eq('ingredient_id', editingIngredient.id),
            supabase
              .from('recipe_items')
              .select('id', { count: 'exact', head: true })
              .eq('business_id', businessId)
              .eq('ingredient_id', editingIngredient.id),
          ]);
          const isUsed =
            (movRes.count ?? 0) > 0 ||
            (poRes.count ?? 0) > 0 ||
            (recRes.count ?? 0) > 0;
          if (isUsed) {
            throw new Error(
              'Satuan dasar tidak dapat diubah karena bahan sudah digunakan dalam transaksi atau resep.',
            );
          }
        }

        const { error: updateError } = await supabase
          .from('ingredients')
          .update({
            sku: sku.trim(),
            name: name.trim(),
            base_unit_id: baseUnitId,
            min_stock: parsedMinStock,
          })
          .eq('id', editingIngredient.id)
          .eq('business_id', businessId);
        if (updateError) throw updateError;

        const oldCost = Number(editingIngredient.inventory_balances?.[0]?.average_cost ?? 0);
        if (canAdjustStock && parsedUnitCost !== oldCost) {
          const { error: rpcError } = await supabase.rpc('adjust_inventory_atomic', {
            p_business_id: businessId,
            p_ingredient_id: editingIngredient.id,
            p_quantity_delta: 0,
            p_unit_cost: parsedUnitCost,
            p_movement_type: 'adjustment_in',
            p_notes: 'Perubahan harga/modal bahan',
          });
          if (rpcError) throw rpcError;
        }
      } else {
        if (Number.isNaN(parsedInitialStock) || parsedInitialStock < 0) {
          throw new Error('Stok awal harus berupa angka >= 0.');
        }

        const { data: inserted, error: insertError } = await supabase
          .from('ingredients')
          .insert({
            business_id: businessId,
            sku: sku.trim(),
            name: name.trim(),
            base_unit_id: baseUnitId,
            min_stock: parsedMinStock,
            is_active: true,
          })
          .select('id')
          .single();
        if (insertError) throw insertError;

        if ((parsedInitialStock > 0 || parsedUnitCost > 0) && canAdjustStock) {
          const { error: rpcError } = await supabase.rpc('adjust_inventory_atomic', {
            p_business_id: businessId,
            p_ingredient_id: inserted.id,
            p_quantity_delta: parsedInitialStock,
            p_unit_cost: parsedUnitCost,
            p_movement_type: 'adjustment_in',
            p_notes: 'Stok awal bahan baru',
          });
          if (rpcError) throw rpcError;
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ingredients', businessId] });
      setIngredientModalOpen(false);
    },
    onError: (err: Error) => {
      setFormError(err.message || 'Gagal menyimpan data bahan baku.');
    },
  });

  const adjustStockMutation = useMutation({
    mutationFn: async () => {
      if (!businessId || !adjustTarget) throw new Error('Data bahan tidak valid.');
      const qty = Number(adjustQty);
      if (Number.isNaN(qty) || qty <= 0) {
        throw new Error('Jumlah penyesuaian harus lebih dari 0.');
      }
      const cost = adjustCost.trim() === '' ? null : Number(adjustCost);
      if (cost !== null && (Number.isNaN(cost) || cost < 0)) {
        throw new Error('Harga/modal harus berupa angka >= 0.');
      }

      const delta = adjustType === 'adjustment_in' ? qty : -qty;
      const { error } = await supabase.rpc('adjust_inventory_atomic', {
        p_business_id: businessId,
        p_ingredient_id: adjustTarget.id,
        p_quantity_delta: delta,
        p_unit_cost: cost,
        p_movement_type: adjustType,
        p_notes: adjustNotes.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ingredients', businessId] });
      setAdjustModalOpen(false);
    },
    onError: (err: Error) => {
      setAdjustError(err.message || 'Gagal menyesuaikan stok.');
    },
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inventaris Bahan Baku"
        description="Saldo stok real-time dengan Moving Weighted Average"
        actions={
          canWriteIngredient ? (
            <Button onClick={openAddModal} size="sm">
              <Plus className="mr-1.5 h-4 w-4" />
              Tambah Bahan
            </Button>
          ) : null
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
              <tr>
                <th className="px-4 py-2.5">SKU</th>
                <th className="px-4 py-2.5">Bahan Baku</th>
                <th className="px-4 py-2.5 text-right">Stok Tersedia</th>
                <th className="px-4 py-2.5 text-right">Min. Stok</th>
                <th className="px-4 py-2.5 text-right">Avg Cost</th>
                <th className="px-4 py-2.5 text-right">Nilai Total</th>
                <th className="px-4 py-2.5">Status</th>
                {(canWriteIngredient || canAdjustStock) && (
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9E6E0]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#96918A]">
                    Memuat inventaris...
                  </td>
                </tr>
              ) : (ingredients ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      icon={Boxes}
                      title="Belum ada bahan baku"
                      description="Data bahan baku dan saldo stok akan tampil di sini."
                    />
                  </td>
                </tr>
              ) : (
                ingredients?.map((ing) => {
                  const bal = ing.inventory_balances?.[0];
                  const qty = Number(bal?.quantity_on_hand ?? 0);
                  const isCritical = qty <= Number(ing.min_stock);
                  return (
                    <tr key={ing.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                      <td className="px-4 py-2.5 font-mono text-xs text-[#77736D]">
                        {ing.sku}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#242424]">
                        {ing.name}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <span
                          className={`inline-flex items-center justify-end gap-1.5 font-medium ${
                            isCritical ? 'text-[#965D14]' : 'text-[#242424]'
                          }`}
                        >
                          {isCritical && <AlertTriangle className="h-3.5 w-3.5" />}
                          {qty} {ing.units?.code}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                        {ing.min_stock} {ing.units?.code}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                        {formatIDR(bal?.average_cost ?? 0)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                        {formatIDR(bal?.total_value ?? 0)}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={isCritical ? 'warning' : 'success'}>
                          {isCritical ? 'Kritis' : 'Aman'}
                        </Badge>
                      </td>
                      {(canWriteIngredient || canAdjustStock) && (
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canAdjustStock && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => openAdjustModal(ing)}
                                title="Sesuaikan Stok"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canWriteIngredient && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openEditModal(ing)}
                                title="Edit Bahan"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal Tambah / Edit Bahan */}
      <Modal
        open={ingredientModalOpen}
        onClose={() => setIngredientModalOpen(false)}
        title={editingIngredient ? 'Edit Bahan Baku' : 'Tambah Bahan Baku'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFormError('');
            saveIngredientMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {formError && (
            <div className="rounded-md bg-[#FDECEC] px-3 py-2 text-xs text-[#B42318]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">SKU</label>
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="ING-001"
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Satuan Dasar</label>
              <select
                required
                value={baseUnitId}
                onChange={(e) => setBaseUnitId(e.target.value)}
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              >
                <option value="">Pilih satuan</option>
                {baseUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#77736D]">Nama Bahan Baku</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Daging Sapi Giling"
              className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Stok Minimum</label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Harga / Modal (IDR)</label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
          </div>

          {!editingIngredient && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Stok Awal</label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={initialStock}
                onChange={(e) => setInitialStock(e.target.value)}
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIngredientModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={saveIngredientMutation.isPending}>
              {saveIngredientMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Penyesuaian Stok */}
      <Modal
        open={adjustModalOpen}
        onClose={() => setAdjustModalOpen(false)}
        title={`Penyesuaian Stok: ${adjustTarget?.name ?? ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAdjustError('');
            adjustStockMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {adjustError && (
            <div className="rounded-md bg-[#FDECEC] px-3 py-2 text-xs text-[#B42318]">
              {adjustError}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#77736D]">Jenis Penyesuaian</label>
            <select
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value as 'adjustment_in' | 'adjustment_out' | 'waste')}
              className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
            >
              <option value="adjustment_in">Tambah Stok (Adjustment In)</option>
              <option value="adjustment_out">Kurangi Stok (Adjustment Out)</option>
              <option value="waste">Susut / Rusak (Waste)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">
                Jumlah ({adjustTarget?.units?.code ?? ''})
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={adjustQty}
                onChange={(e) => setAdjustQty(e.target.value)}
                placeholder="0"
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#77736D]">Harga / Modal (IDR)</label>
              <input
                type="number"
                step="any"
                min="0"
                value={adjustCost}
                onChange={(e) => setAdjustCost(e.target.value)}
                className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#77736D]">Catatan</label>
            <input
              type="text"
              value={adjustNotes}
              onChange={(e) => setAdjustNotes(e.target.value)}
              placeholder="Alasan penyesuaian stok..."
              className="w-full rounded-md border border-[#D8D3C8] bg-white px-3 py-2 text-sm text-[#242424] focus:border-[#242424] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setAdjustModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={adjustStockMutation.isPending}>
              {adjustStockMutation.isPending ? 'Menyimpan...' : 'Simpan Penyesuaian'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
