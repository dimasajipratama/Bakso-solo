import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  UserPlus,
  Pencil,
  KeyRound,
  Power,
  Trash2,
  Users,
  ShieldCheck,
  AlertCircle,
  Search,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatDateTime } from '@/lib/format';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '@/components/ui';

interface StaffMember {
  id: string;
  business_id: string;
  user_id: string;
  role: 'owner' | 'admin' | 'pic';
  is_active: boolean;
  created_at: string;
  profiles: {
    full_name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
}

async function invokeManageStaff(payload: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('manage-staff', {
    body: payload,
  });

  if (error) {
    // Try to extract server JSON error if available
    const contextError = (error as { context?: { json?: () => Promise<{ error?: string }> } })
      .context;
    if (contextError?.json) {
      try {
        const body = await contextError.json();
        if (body?.error) throw new Error(body.error);
      } catch {
        // fall through to generic error
      }
    }
    throw new Error(error.message || 'Gagal memproses permintaan staff');
  }

  if (data?.error) {
    throw new Error(data.error);
  }

  return data;
}

export function StaffPage() {
  const { businessId, role: currentUserRole, user } = useAuth();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<StaffMember | null>(null);
  const [resetTarget, setResetTarget] = useState<StaffMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  // Create form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'admin' | 'pic'>('pic');

  // Edit form state
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<'admin' | 'pic'>('pic');

  // Reset password state
  const [newPassword, setNewPassword] = useState('');

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'owner' | 'admin' | 'pic'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const canManage = currentUserRole === 'owner' || currentUserRole === 'admin';

  const { data: staff, isLoading, error } = useQuery({
    queryKey: ['staff', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('business_members')
        .select('*, profiles(full_name, email, phone)')
        .eq('business_id', businessId!)
        .order('created_at');
      if (err) throw err;
      return data as StaffMember[];
    },
  });

  const invalidateStaff = () => {
    queryClient.invalidateQueries({ queryKey: ['staff', businessId] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      invokeManageStaff({
        action: 'create',
        business_id: businessId,
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim() || null,
        password,
        role: staffRole,
      }),
    onSuccess: () => {
      invalidateStaff();
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setStaffRole('pic');
      setFeedback({ type: 'success', message: 'Akun staff berhasil dibuat.' });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', message: err.message });
    },
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editTarget) throw new Error('Target tidak valid');
      return invokeManageStaff({
        action: 'update',
        business_id: businessId,
        target_user_id: editTarget.user_id,
        full_name: editName.trim(),
        phone: editPhone.trim() || null,
        role: editTarget.role === 'owner' ? undefined : editRole,
      });
    },
    onSuccess: () => {
      invalidateStaff();
      setEditTarget(null);
      setFeedback({ type: 'success', message: 'Informasi staff berhasil diperbarui.' });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', message: err.message });
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ targetUserId, isActive }: { targetUserId: string; isActive: boolean }) =>
      invokeManageStaff({
        action: 'toggle_active',
        business_id: businessId,
        target_user_id: targetUserId,
        is_active: isActive,
      }),
    onSuccess: () => {
      invalidateStaff();
      setFeedback({ type: 'success', message: 'Status akun staff berhasil diperbarui.' });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', message: err.message });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: () => {
      if (!resetTarget) throw new Error('Target tidak valid');
      return invokeManageStaff({
        action: 'reset_password',
        business_id: businessId,
        target_user_id: resetTarget.user_id,
        password: newPassword,
      });
    },
    onSuccess: () => {
      setResetTarget(null);
      setNewPassword('');
      setFeedback({ type: 'success', message: 'Password staff berhasil direset.' });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', message: err.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!deleteTarget) throw new Error('Target tidak valid');
      return invokeManageStaff({
        action: 'delete',
        business_id: businessId,
        target_user_id: deleteTarget.user_id,
      });
    },
    onSuccess: () => {
      invalidateStaff();
      setDeleteTarget(null);
      setFeedback({ type: 'success', message: 'Keanggotaan staff berhasil dihapus.' });
    },
    onError: (err: Error) => {
      setFeedback({ type: 'error', message: err.message });
    },
  });

  const canModifyMember = (member: StaffMember) => {
    if (!canManage) return false;
    if (member.role === 'owner' && currentUserRole !== 'owner') return false;
    return true;
  };

  const openEditModal = (member: StaffMember) => {
    setFeedback(null);
    setEditTarget(member);
    setEditName(member.profiles?.full_name ?? '');
    setEditPhone(member.profiles?.phone ?? '');
    setEditRole(member.role === 'admin' ? 'admin' : 'pic');
  };

  const roleBadgeVariant = (r: StaffMember['role']) => {
    if (r === 'owner') return 'info';
    if (r === 'admin') return 'warning';
    return 'neutral';
  };

  const filteredStaff = (staff ?? []).filter((member) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (member.profiles?.full_name ?? '').toLowerCase().includes(q) ||
      (member.profiles?.email ?? '').toLowerCase().includes(q) ||
      (member.profiles?.phone ?? '').toLowerCase().includes(q);
    const matchesRole = roleFilter === 'all' || member.role === roleFilter;
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' ? member.is_active : !member.is_active);
    return matchesSearch && matchesRole && matchesStatus;
  });

  if (currentUserRole === 'pic') {
    return (
      <Card className="p-8 text-center">
        <ShieldCheck className="mx-auto h-8 w-8 text-[#96918A]" />
        <h2 className="mt-3 text-base font-semibold text-[#242424]">Akses Terbatas</h2>
        <p className="mt-1 text-[13px] text-[#77736D]">
          Role PIC tidak memiliki akses ke halaman manajemen staff.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Staff & Akses"
        description="Kelola akun staff, role (Admin & PIC), status aktif, dan akses sistem"
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setFeedback(null);
                setCreateOpen(true);
              }}
            >
              <UserPlus className="h-4 w-4" />
              Tambah Staff
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-[13px] ${
            feedback.type === 'success'
              ? 'border-[#CCE5D7] bg-[#EEF7F2] text-[#1E6B47]'
              : 'border-[#F3D0D0] bg-[#FDF1F1] text-[#A32D2C]'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline hover:no-underline"
          >
            Tutup
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-[#F3D0D0] bg-[#FDF1F1] p-4 text-[13px] text-[#A32D2C]">
          Gagal memuat daftar staff: {(error as Error).message}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#96918A]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama, email, atau telepon..."
            className="w-full rounded-md border border-[#D8D3CA] bg-white py-1.5 pl-9 pr-3 text-[13px] text-[#242424] placeholder:text-[#96918A] focus:border-[#A74738] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
            className="rounded-md border border-[#D8D3CA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#242424] focus:border-[#A74738] focus:outline-none"
          >
            <option value="all">Semua Role</option>
            <option value="owner">Owner</option>
            <option value="admin">Admin</option>
            <option value="pic">PIC</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-md border border-[#D8D3CA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#242424] focus:border-[#A74738] focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Nama</th>
                <th className="px-5 py-3.5">Email</th>
                <th className="px-5 py-3.5">Role</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5">Bergabung</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                    Memuat daftar staff...
                  </td>
                </tr>
              ) : filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={Users}
                      title="Belum ada staff terdaftar"
                      description="Tambahkan akun Admin atau PIC untuk mulai mengelola operasional."
                    />
                  </td>
                </tr>
              ) : (
                filteredStaff.map((m) => {
                  const modifiable = canModifyMember(m);
                  const isSelf = m.user_id === user?.id;
                  return (
                    <tr key={m.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900">
                          {m.profiles?.full_name ?? '-'}
                          {isSelf && (
                            <span className="ml-2 text-xs font-normal text-slate-400">(Anda)</span>
                          )}
                        </div>
                        {m.profiles?.phone && (
                          <div className="text-xs text-slate-500">{m.profiles.phone}</div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">{m.profiles?.email ?? '-'}</td>
                      <td className="px-5 py-3.5">
                        <Badge variant={roleBadgeVariant(m.role)}>{m.role.toUpperCase()}</Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge variant={m.is_active ? 'success' : 'neutral'}>
                          {m.is_active ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-slate-500">{formatDateTime(m.created_at)}</td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          {modifiable ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Edit informasi staff"
                                onClick={() => openEditModal(m)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Reset password"
                                onClick={() => {
                                  setFeedback(null);
                                  setNewPassword('');
                                  setResetTarget(m);
                                }}
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </Button>
                              {!isSelf && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title={m.is_active ? 'Nonaktifkan akun' : 'Aktifkan akun'}
                                  disabled={toggleActiveMutation.isPending}
                                  onClick={() =>
                                    toggleActiveMutation.mutate({
                                      targetUserId: m.user_id,
                                      isActive: !m.is_active,
                                    })
                                  }
                                >
                                  <Power
                                    className={`h-3.5 w-3.5 ${
                                      m.is_active ? 'text-emerald-600' : 'text-slate-400'
                                    }`}
                                  />
                                </Button>
                              )}
                              {m.role !== 'owner' && !isSelf && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Hapus keanggotaan staff"
                                  onClick={() => {
                                    setFeedback(null);
                                    setDeleteTarget(m);
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                </Button>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">Dilindungi</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal Tambah Staff */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tambah Staff Baru"
        description="Buat akun baru untuk Admin atau PIC. Akun langsung aktif setelah dibuat."
      >
        <form
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Nama Lengkap</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Contoh: Budi Santoso"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="budi@baksosolo.id"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              No. HP (Opsional)
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="08123456789"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as 'admin' | 'pic')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            >
              <option value="pic">PIC (Kasir & Operasional)</option>
              <option value="admin">Admin (Manajemen Operasional)</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Menyimpan...' : 'Buat Akun'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Edit Staff */}
      <Modal
        open={!!editTarget}
        onClose={() => setEditTarget(null)}
        title="Edit Informasi Staff"
        description={editTarget?.profiles?.email ?? undefined}
      >
        <form
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            updateMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Nama Lengkap</label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">No. HP</label>
            <input
              type="text"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          {editTarget?.role !== 'owner' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as 'admin' | 'pic')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              >
                <option value="pic">PIC</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>
              Batal
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Menyimpan...' : 'Simpan Perubahan'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Reset Password */}
      <Modal
        open={!!resetTarget}
        onClose={() => setResetTarget(null)}
        title="Reset Password Staff"
        description={`Atur ulang password untuk ${resetTarget?.profiles?.full_name ?? 'staff'}`}
      >
        <form
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            resetPasswordMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Password Baru</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setResetTarget(null)}>
              Batal
            </Button>
            <Button type="submit" disabled={resetPasswordMutation.isPending}>
              {resetPasswordMutation.isPending ? 'Memproses...' : 'Reset Password'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Hapus Staff */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Keanggotaan Staff"
        description="Tindakan ini akan mencabut akses staff dari bisnis ini."
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Apakah Anda yakin ingin menghapus{' '}
            <span className="font-semibold text-slate-900">
              {deleteTarget?.profiles?.full_name ?? deleteTarget?.profiles?.email}
            </span>{' '}
            dari daftar staff?
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? 'Menghapus...' : 'Ya, Hapus'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
