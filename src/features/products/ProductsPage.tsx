import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Edit2,
  FolderKanban,
  Layers,
  Plus,
  Search,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR } from '@/lib/format';
import type { Product, ProductCategory } from '@/types/database';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';

type ActiveTab = 'products' | 'categories';

export function ProductsPage() {
  const { businessId, role, hasPermission } = useAuth();
  const isOwner = role === 'owner';
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<ActiveTab>('products');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoryId, setFilterCategoryId] = useState<string>('all');
  const [groupByCategory, setGroupByCategory] = useState(false);

  // Product modal state
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [productError, setProductError] = useState<string | null>(null);

  // Category modal state
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ProductCategory | null>(null);
  const [catName, setCatName] = useState('');
  const [catDescription, setCatDescription] = useState('');
  const [catActive, setCatActive] = useState(true);
  const [catError, setCatError] = useState<string | null>(null);

  // Delete category confirmation state
  const [deletingCategory, setDeletingCategory] = useState<ProductCategory | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const { data: products, isLoading } = useQuery({
    queryKey: ['products', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('*, product_categories(name)')
        .eq('business_id', businessId!)
        .order('name');
      if (error) throw error;
      return data as Product[];
    },
  });

  const { data: categories, isLoading: isLoadingCategories } = useQuery({
    queryKey: ['product-categories', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('product_categories')
        .select('*')
        .eq('business_id', businessId!)
        .order('sort_order')
        .order('name');
      if (error) throw error;
      return data as ProductCategory[];
    },
  });

  const activeCategories = useMemo(
    () => (categories ?? []).filter((c) => c.is_active),
    [categories],
  );

  const productCountByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of products ?? []) {
      if (p.category_id) {
        counts[p.category_id] = (counts[p.category_id] ?? 0) + 1;
      }
    }
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (products ?? []).filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q);
      const matchesCategory =
        filterCategoryId === 'all'
          ? true
          : filterCategoryId === 'uncategorized'
            ? !p.category_id
            : p.category_id === filterCategoryId;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchQuery, filterCategoryId]);

  const groupedProducts = useMemo(() => {
    const groups: { key: string; label: string; items: Product[] }[] = [];
    const map = new Map<string, Product[]>();
    for (const p of filteredProducts) {
      const key = p.category_id ?? '__uncategorized__';
      const list = map.get(key) ?? [];
      list.push(p);
      map.set(key, list);
    }
    for (const cat of categories ?? []) {
      const items = map.get(cat.id);
      if (items && items.length > 0) {
        groups.push({ key: cat.id, label: cat.name, items });
      }
    }
    const uncategorized = map.get('__uncategorized__');
    if (uncategorized && uncategorized.length > 0) {
      groups.push({ key: '__uncategorized__', label: 'Tanpa Kategori', items: uncategorized });
    }
    return groups;
  }, [filteredProducts, categories]);

  const openCreateProduct = () => {
    setEditingProduct(null);
    setSku('');
    setName('');
    setPrice('');
    setCategoryId('');
    setProductError(null);
    setShowProductModal(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setSku(p.sku);
    setName(p.name);
    setPrice(String(p.selling_price));
    setCategoryId(p.category_id ?? '');
    setProductError(null);
    setShowProductModal(true);
  };

  const saveProductMutation = useMutation({
    mutationFn: async () => {
      if (editingProduct) {
        const { error } = await supabase
          .from('products')
          .update({
            sku: sku.trim(),
            name: name.trim(),
            selling_price: Number(price),
            category_id: categoryId || null,
          })
          .eq('id', editingProduct.id)
          .eq('business_id', businessId!);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('products').insert({
          business_id: businessId,
          sku: sku.trim(),
          name: name.trim(),
          selling_price: Number(price),
          category_id: categoryId || null,
          is_active: true,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      setShowProductModal(false);
      setEditingProduct(null);
      setSku('');
      setName('');
      setPrice('');
      setCategoryId('');
      setProductError(null);
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['active-products'] });
    },
    onError: (err: Error) => {
      setProductError(err.message);
    },
  });

  const openCreateCategory = () => {
    setEditingCategory(null);
    setCatName('');
    setCatDescription('');
    setCatActive(true);
    setCatError(null);
    setShowCategoryModal(true);
  };

  const openEditCategory = (cat: ProductCategory) => {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatDescription(cat.description ?? '');
    setCatActive(cat.is_active);
    setCatError(null);
    setShowCategoryModal(true);
  };

  const saveCategoryMutation = useMutation({
    mutationFn: async () => {
      const trimmedName = catName.trim();
      if (!trimmedName) {
        throw new Error('Nama kategori wajib diisi.');
      }
      const duplicate = (categories ?? []).find(
        (c) =>
          c.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
          c.id !== editingCategory?.id,
      );
      if (duplicate) {
        throw new Error(`Kategori "${trimmedName}" sudah ada.`);
      }

      if (editingCategory) {
        const { error } = await supabase
          .from('product_categories')
          .update({
            name: trimmedName,
            description: catDescription.trim() || null,
            is_active: catActive,
          })
          .eq('id', editingCategory.id)
          .eq('business_id', businessId!);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('product_categories').insert({
          business_id: businessId,
          name: trimmedName,
          description: catDescription.trim() || null,
          is_active: catActive,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      setShowCategoryModal(false);
      setEditingCategory(null);
      setCatName('');
      setCatDescription('');
      setCatActive(true);
      setCatError(null);
      queryClient.invalidateQueries({ queryKey: ['product-categories'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['active-products'] });
    },
    onError: (err: Error) => {
      setCatError(err.message);
    },
  });

  const toggleCategoryMutation = useMutation({
    mutationFn: async (cat: ProductCategory) => {
      const { error } = await supabase
        .from('product_categories')
        .update({ is_active: !cat.is_active })
        .eq('id', cat.id)
        .eq('business_id', businessId!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['product-categories'] });
      queryClient.invalidateQueries({ queryKey: ['active-products'] });
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: async (cat: ProductCategory) => {
      const usedCount = productCountByCategory[cat.id] ?? 0;
      if (usedCount > 0) {
        throw new Error(
          `Kategori "${cat.name}" masih digunakan oleh ${usedCount} produk dan tidak dapat dihapus.`,
        );
      }
      const { error } = await supabase
        .from('product_categories')
        .delete()
        .eq('id', cat.id)
        .eq('business_id', businessId!);
      if (error) throw error;
    },
    onSuccess: () => {
      setDeletingCategory(null);
      setDeleteError(null);
      queryClient.invalidateQueries({ queryKey: ['product-categories'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['active-products'] });
    },
    onError: (err: Error) => {
      setDeleteError(err.message);
    },
  });

  const canEditProduct = hasPermission('products.update');

  const renderProductRows = (items: Product[]) =>
    items.map((p) => (
      <tr key={p.id} className="transition-colors hover:bg-[#F7F6F2]/70">
        <td className="px-4 py-2.5 font-mono text-xs text-[#77736D]">{p.sku}</td>
        <td className="px-4 py-2.5 font-medium text-[#242424]">{p.name}</td>
        <td className="px-4 py-2.5 text-[#77736D]">
          {p.product_categories?.name ? (
            <Badge variant="neutral">{p.product_categories.name}</Badge>
          ) : (
            <span className="text-xs text-[#96918A]">Tanpa Kategori</span>
          )}
        </td>
        <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
          {formatIDR(p.selling_price)}
        </td>
        <td className="px-4 py-2.5">
          <Badge variant={p.is_active ? 'success' : 'neutral'}>
            {p.is_active ? 'Aktif' : 'Nonaktif'}
          </Badge>
        </td>
        {canEditProduct && (
          <td className="px-4 py-2.5 text-right">
            <button
              type="button"
              onClick={() => openEditProduct(p)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#77736D] hover:bg-[#F1EFE9] hover:text-[#242424]"
            >
              <Edit2 className="h-3.5 w-3.5" />
              Edit
            </button>
          </td>
        )}
      </tr>
    ));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Produk & Menu"
        description="Kelola daftar menu, SKU, harga jual, dan kategori"
        actions={
          <div className="flex items-center gap-2">
            {activeTab === 'products' && hasPermission('products.create') && (
              <Button onClick={openCreateProduct}>
                <Plus className="h-4 w-4" />
                Tambah Produk
              </Button>
            )}
            {activeTab === 'categories' && isOwner && (
              <Button onClick={openCreateCategory}>
                <Plus className="h-4 w-4" />
                Tambah Kategori
              </Button>
            )}
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[#E9E6E0]">
        <button
          type="button"
          onClick={() => setActiveTab('products')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2 text-[13px] font-medium transition-colors ${
            activeTab === 'products'
              ? 'border-[#A74738] text-[#A74738]'
              : 'border-transparent text-[#77736D] hover:text-[#242424]'
          }`}
        >
          <UtensilsCrossed className="h-4 w-4" />
          Daftar Produk
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('categories')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2 text-[13px] font-medium transition-colors ${
            activeTab === 'categories'
              ? 'border-[#A74738] text-[#A74738]'
              : 'border-transparent text-[#77736D] hover:text-[#242424]'
          }`}
        >
          <FolderKanban className="h-4 w-4" />
          Kategori Produk
        </button>
      </div>

      {activeTab === 'products' ? (
        <>
          {/* Filter & Search Bar */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#96918A]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau SKU produk..."
                  className="w-full rounded-md border border-[#E9E6E0] bg-white py-1.5 pl-9 pr-3 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
                />
              </div>
              <select
                value={filterCategoryId}
                onChange={(e) => setFilterCategoryId(e.target.value)}
                className="rounded-md border border-[#E9E6E0] bg-white px-3 py-1.5 text-[13px] text-[#242424] focus:border-[#A74738] focus:outline-none"
              >
                <option value="all">Semua Kategori</option>
                <option value="uncategorized">Tanpa Kategori</option>
                {(categories ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {!c.is_active ? ' (Nonaktif)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <Button
              variant={groupByCategory ? 'primary' : 'secondary'}
              onClick={() => setGroupByCategory((v) => !v)}
            >
              <Layers className="h-4 w-4" />
              {groupByCategory ? 'Dikelompokkan' : 'Kelompokkan Kategori'}
            </Button>
          </div>

          {groupByCategory ? (
            isLoading ? (
              <Card className="p-8 text-center text-[13px] text-[#96918A]">
                Memuat produk...
              </Card>
            ) : groupedProducts.length === 0 ? (
              <Card className="p-4">
                <EmptyState
                  icon={UtensilsCrossed}
                  title="Tidak ada produk ditemukan"
                  description="Coba ubah filter kategori atau kata kunci pencarian."
                />
              </Card>
            ) : (
              <div className="space-y-4">
                {groupedProducts.map((group) => (
                  <Card key={group.key} className="overflow-hidden">
                    <div className="flex items-center justify-between border-b border-[#E9E6E0] bg-[#F7F6F2] px-4 py-2.5">
                      <span className="text-[13px] font-semibold text-[#242424]">
                        {group.label}
                      </span>
                      <Badge variant="neutral">{group.items.length} produk</Badge>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[13px]">
                        <thead className="border-b border-[#E9E6E0] bg-[#FAF9F6] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                          <tr>
                            <th className="px-4 py-2">SKU</th>
                            <th className="px-4 py-2">Nama Produk</th>
                            <th className="px-4 py-2">Kategori</th>
                            <th className="px-4 py-2 text-right">Harga Jual</th>
                            <th className="px-4 py-2">Status</th>
                            {canEditProduct && <th className="px-4 py-2 text-right">Aksi</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E9E6E0]">
                          {renderProductRows(group.items)}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                ))}
              </div>
            )
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                    <tr>
                      <th className="px-4 py-2.5">SKU</th>
                      <th className="px-4 py-2.5">Nama Produk</th>
                      <th className="px-4 py-2.5">Kategori</th>
                      <th className="px-4 py-2.5 text-right">Harga Jual</th>
                      <th className="px-4 py-2.5">Status</th>
                      {canEditProduct && <th className="px-4 py-2.5 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9E6E0]">
                    {isLoading ? (
                      <tr>
                        <td
                          colSpan={canEditProduct ? 6 : 5}
                          className="px-4 py-8 text-center text-[#96918A]"
                        >
                          Memuat produk...
                        </td>
                      </tr>
                    ) : filteredProducts.length === 0 ? (
                      <tr>
                        <td colSpan={canEditProduct ? 6 : 5}>
                          <EmptyState
                            icon={UtensilsCrossed}
                            title="Belum ada produk"
                            description="Tambahkan menu pertama Anda atau ubah filter pencarian."
                          />
                        </td>
                      </tr>
                    ) : (
                      renderProductRows(filteredProducts)
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      ) : (
        /* Kategori Produk Tab */
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                <tr>
                  <th className="px-4 py-2.5">Nama Kategori</th>
                  <th className="px-4 py-2.5">Deskripsi</th>
                  <th className="px-4 py-2.5 text-right">Jumlah Produk</th>
                  <th className="px-4 py-2.5">Status</th>
                  {isOwner && <th className="px-4 py-2.5 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9E6E0]">
                {isLoadingCategories ? (
                  <tr>
                    <td
                      colSpan={isOwner ? 5 : 4}
                      className="px-4 py-8 text-center text-[#96918A]"
                    >
                      Memuat kategori...
                    </td>
                  </tr>
                ) : (categories ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={isOwner ? 5 : 4}>
                      <EmptyState
                        icon={FolderKanban}
                        title="Belum ada kategori"
                        description="Tambahkan kategori untuk mengelompokkan produk Anda."
                      />
                    </td>
                  </tr>
                ) : (
                  (categories ?? []).map((cat) => {
                    const usedCount = productCountByCategory[cat.id] ?? 0;
                    return (
                      <tr key={cat.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                        <td className="px-4 py-2.5 font-medium text-[#242424]">{cat.name}</td>
                        <td className="px-4 py-2.5 text-[#77736D]">
                          {cat.description || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[#77736D]">
                          {usedCount}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant={cat.is_active ? 'success' : 'neutral'}>
                            {cat.is_active ? 'Aktif' : 'Nonaktif'}
                          </Badge>
                        </td>
                        {isOwner && (
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditCategory(cat)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#77736D] hover:bg-[#F1EFE9] hover:text-[#242424]"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleCategoryMutation.mutate(cat)}
                                disabled={toggleCategoryMutation.isPending}
                                className="rounded-md px-2 py-1 text-xs font-medium text-[#77736D] hover:bg-[#F1EFE9] hover:text-[#242424]"
                              >
                                {cat.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeletingCategory(cat);
                                }}
                                disabled={usedCount > 0}
                                title={
                                  usedCount > 0
                                    ? 'Kategori masih digunakan oleh produk'
                                    : 'Hapus kategori'
                                }
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#A32D2C] hover:bg-[#FDF1F1] disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Hapus
                              </button>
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
      )}

      {/* Modal Tambah/Edit Produk */}
      <Modal
        open={showProductModal}
        onClose={() => setShowProductModal(false)}
        title={editingProduct ? 'Edit Produk' : 'Tambah Produk Baru'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveProductMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {productError && (
            <div className="rounded-md border border-[#F3D0D0] bg-[#FDF1F1] p-2.5 text-xs text-[#A32D2C]">
              {productError}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">SKU</label>
            <input
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              required
              placeholder="BAK-001"
              className="w-full rounded-md border border-[#E9E6E0] px-3 py-1.5 text-[13px] focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">Nama Produk</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Bakso Urat Spesial"
              className="w-full rounded-md border border-[#E9E6E0] px-3 py-1.5 text-[13px] focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">Kategori</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-md border border-[#E9E6E0] px-3 py-1.5 text-[13px] focus:border-[#A74738] focus:outline-none"
            >
              <option value="">-- Tanpa Kategori --</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">Harga Jual (Rp)</label>
            <input
              type="number"
              min="0"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
              placeholder="18000"
              className="w-full rounded-md border border-[#E9E6E0] px-3 py-1.5 text-[13px] focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setShowProductModal(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saveProductMutation.isPending}>
              {saveProductMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah/Edit Kategori */}
      <Modal
        open={showCategoryModal}
        onClose={() => setShowCategoryModal(false)}
        title={editingCategory ? 'Edit Kategori' : 'Tambah Kategori Baru'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveCategoryMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {catError && (
            <div className="rounded-md border border-[#F3D0D0] bg-[#FDF1F1] p-2.5 text-xs text-[#A32D2C]">
              {catError}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">
              Nama Kategori <span className="text-[#A32D2C]">*</span>
            </label>
            <input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              required
              placeholder="Contoh: Bakso, Mie Ayam, Minuman"
              className="w-full rounded-md border border-[#E9E6E0] px-3 py-1.5 text-[13px] focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#242424]">
              Deskripsi (Opsional)
            </label>
            <textarea
              value={catDescription}
              onChange={(e) => setCatDescription(e.target.value)}
              rows={2}
              placeholder="Keterangan singkat kategori"
              className="w-full rounded-md border border-[#E9E6E0] px-3 py-1.5 text-[13px] focus:border-[#A74738] focus:outline-none"
            />
          </div>
          <label className="flex items-center gap-2 text-[13px] text-[#242424]">
            <input
              type="checkbox"
              checked={catActive}
              onChange={(e) => setCatActive(e.target.checked)}
              className="h-4 w-4 rounded border-[#E9E6E0] accent-[#A74738]"
            />
            Kategori Aktif
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setShowCategoryModal(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saveCategoryMutation.isPending}>
              {saveCategoryMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus Kategori */}
      <Modal
        open={!!deletingCategory}
        onClose={() => setDeletingCategory(null)}
        title="Hapus Kategori"
      >
        <div className="space-y-3.5">
          {deleteError && (
            <div className="rounded-md border border-[#F3D0D0] bg-[#FDF1F1] p-2.5 text-xs text-[#A32D2C]">
              {deleteError}
            </div>
          )}
          <p className="text-[13px] text-[#242424]">
            Apakah Anda yakin ingin menghapus kategori{' '}
            <span className="font-semibold">{deletingCategory?.name}</span>?
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setDeletingCategory(null)}>
              Batal
            </Button>
            <Button
              type="button"
              disabled={deleteCategoryMutation.isPending}
              onClick={() => deletingCategory && deleteCategoryMutation.mutate(deletingCategory)}
            >
              {deleteCategoryMutation.isPending ? 'Menghapus...' : 'Hapus'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
