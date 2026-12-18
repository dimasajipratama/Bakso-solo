import React, { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingBag,
  UtensilsCrossed,
  Tag,
  Boxes,
  Truck,
  Wallet,
  BookOpen,
  Clock,
  Users,
  Settings,
  ShieldAlert,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Badge } from '@/components/ui';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: string;
  group: 'Operasional' | 'Keuangan' | 'Administrasi';
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, permission: 'dashboard.view', group: 'Operasional' },
  { label: 'Pesanan (POS)', to: '/orders', icon: ShoppingBag, permission: 'orders.view', group: 'Operasional' },
  { label: 'Produk & Resep', to: '/products', icon: UtensilsCrossed, permission: 'products.view', group: 'Operasional' },
  { label: 'Promo', to: '/promos', icon: Tag, permission: 'orders.view', group: 'Operasional' },
  { label: 'Inventaris', to: '/inventory', icon: Boxes, permission: 'inventory.view', group: 'Operasional' },
  { label: 'Pembelian & Supplier', to: '/purchasing', icon: Truck, permission: 'purchasing.view', group: 'Operasional' },
  { label: 'Shift & Kas', to: '/shifts', icon: Clock, permission: 'shifts.open', group: 'Keuangan' },
  { label: 'Keuangan', to: '/finance', icon: Wallet, permission: 'finance.view', group: 'Keuangan' },
  { label: 'Akuntansi', to: '/accounting', icon: BookOpen, permission: 'accounting.view', group: 'Keuangan' },
  { label: 'Staff & Akses', to: '/staff', icon: Users, permission: 'staff.view', group: 'Administrasi' },
  { label: 'Audit Log', to: '/audit-logs', icon: ShieldAlert, permission: 'audit.view', group: 'Administrasi' },
  { label: 'Pengaturan', to: '/settings', icon: Settings, permission: 'settings.manage', group: 'Administrasi' },
];

const GROUPS: Array<NavItem['group']> = ['Operasional', 'Keuangan', 'Administrasi'];

export function Layout() {
  const { profile, role, membership, hasPermission, signOut } = useAuth();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(item.permission));
  const currentNav = visibleNav.find((item) => location.pathname.startsWith(item.to));

  return (
    <div className="flex h-screen bg-[#F7F6F2] text-[#242424]">
      {/* Mobile / Tablet overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#242424]/35 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Compact Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-56 flex-col border-r border-[#E9E6E0] bg-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-[#E9E6E0] px-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/logo-bakso.jpeg"
              alt={membership?.businesses?.name ?? 'Bakso Solo Pojok Umah'}
              className="h-8 w-8 shrink-0 rounded-md object-cover"
            />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold tracking-tight text-[#242424]">
                {membership?.businesses?.name ?? 'Bakso Solo Pojok Umah'}
              </div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-[#96918A]">
                Restaurant Suite
              </div>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded-md p-1 text-[#96918A] hover:bg-[#F1EFEA] hover:text-[#242424] lg:hidden"
            aria-label="Tutup menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3.5">
          {GROUPS.map((group) => {
            const items = visibleNav.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#96918A]">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = location.pathname.startsWith(item.to);
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={() => setSidebarOpen(false)}
                        className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-l-2 border-[#A74738] bg-[#FAF1EF] text-[#A74738]'
                            : 'border-l-2 border-transparent text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-[#A74738]' : 'text-[#96918A]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="border-t border-[#E9E6E0] p-2.5">
          <div className="flex items-center justify-between gap-2 rounded-md bg-[#F7F6F2] px-2.5 py-2">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-[#242424]">
                {profile?.full_name ?? 'User'}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#96918A]">
                {role ?? '-'}
              </p>
            </div>
            <button
              onClick={signOut}
              title="Keluar"
              className="rounded-md p-1.5 text-[#96918A] transition-colors hover:bg-white hover:text-[#A32D2C]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#E9E6E0] bg-white px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-md p-1.5 text-[#77736D] hover:bg-[#F1EFEA] lg:hidden"
              aria-label="Buka menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-[13px] font-medium text-[#77736D]">
              {currentNav?.group && (
                <span className="hidden text-[#96918A] sm:inline">
                  {currentNav.group} /{' '}
                </span>
              )}
              <span className="font-semibold text-[#242424]">
                {currentNav?.label ?? 'Bakso Solo Pojok Umah'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="neutral">{role ? role.toUpperCase() : 'STAFF'}</Badge>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div className="mx-auto max-w-[1400px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
