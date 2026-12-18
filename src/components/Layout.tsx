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
  X,
  LayoutGrid,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Badge } from '@/components/ui';
import { NotificationBell } from '@/components/NotificationBell';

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

  // Primary bottom-nav items (max 4 + "Lainnya" = 5)
  const PRIMARY_PATHS = ['/dashboard', '/orders', '/products', '/finance'];
  const bottomPrimaryNav = PRIMARY_PATHS
    .map((path) => visibleNav.find((item) => item.to === path))
    .filter((item): item is NavItem => Boolean(item));
  const isMoreActive =
    Boolean(currentNav) && !bottomPrimaryNav.some((item) => item.to === currentNav?.to);

  return (
    <div className="flex h-[100dvh] bg-[#F7F6F2] text-[#242424]">
      {/* Mobile "Lainnya" Bottom Sheet / Drawer */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#242424]/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Desktop Sidebar + Mobile "Lainnya" Sheet */}
      <aside
        className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[82dvh] flex-col rounded-t-2xl border-t border-[#E9E6E0] bg-white pb-[env(safe-area-inset-bottom)] shadow-lg transition-transform duration-200 lg:static lg:inset-y-0 lg:left-0 lg:z-40 lg:max-h-none lg:w-56 lg:translate-y-0 lg:rounded-none lg:border-r lg:border-t-0 lg:pb-0 lg:shadow-none ${
          sidebarOpen ? 'translate-y-0' : 'translate-y-full lg:translate-y-0'
        }`}
      >
        {/* Mobile drag handle */}
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#D8D3CA] lg:hidden" />

        {/* Brand Header */}
        <div className="flex h-13 shrink-0 items-center justify-between border-b border-[#E9E6E0] px-4 lg:h-14 lg:px-3.5">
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
            className="flex h-9 w-9 items-center justify-center rounded-md text-[#96918A] hover:bg-[#F1EFEA] hover:text-[#242424] lg:hidden"
            aria-label="Tutup menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3.5 lg:px-2.5">
          {GROUPS.map((group) => {
            const items = visibleNav.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#96918A]">
                  {group}
                </div>
                <div className="grid grid-cols-1 gap-1 lg:space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = location.pathname.startsWith(item.to);
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={() => setSidebarOpen(false)}
                        className={`flex min-h-[44px] items-center gap-3 rounded-md px-3 py-2 text-[14px] font-medium transition-colors lg:min-h-0 lg:gap-2.5 lg:px-2.5 lg:py-1.5 lg:text-[13px] ${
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
        <div className="shrink-0 border-t border-[#E9E6E0] p-3 lg:p-2.5">
          <div className="flex items-center justify-between gap-2 rounded-md bg-[#F7F6F2] px-3 py-2.5 lg:px-2.5 lg:py-2">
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
              className="flex h-10 w-10 items-center justify-center rounded-md text-[#96918A] transition-colors hover:bg-white hover:text-[#A32D2C] lg:h-auto lg:w-auto lg:p-1.5"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-13 shrink-0 items-center justify-between border-b border-[#E9E6E0] bg-white px-4 lg:h-12 lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/logo-bakso.jpeg"
              alt="Logo"
              className="h-7 w-7 shrink-0 rounded-md object-cover lg:hidden"
            />
            <div className="truncate text-[14px] font-medium text-[#77736D] lg:text-[13px]">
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
          <div className="flex shrink-0 items-center gap-2">
            <NotificationBell />
            <Badge variant="neutral">{role ? role.toUpperCase() : 'STAFF'}</Badge>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-3.5 py-3.5 pb-24 sm:px-6 sm:py-5 lg:pb-6">
          <div className="mx-auto max-w-[1400px]">
            <Outlet />
          </div>
        </main>

        {/* Android Bottom Navigation */}
        <nav
          aria-label="Navigasi utama"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E9E6E0] bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div className="grid h-16 grid-cols-5 items-stretch">
            {bottomPrimaryNav.map((item) => {
              const Icon = item.icon;
              const active = location.pathname.startsWith(item.to);
              const shortLabel =
                item.to === '/orders'
                  ? 'Pesanan'
                  : item.to === '/products'
                    ? 'Produk'
                    : item.label;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`relative flex flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors ${
                    active ? 'text-[#A74738]' : 'text-[#77736D]'
                  }`}
                >
                  {active && (
                    <span className="absolute top-0 h-0.5 w-8 rounded-b-full bg-[#A74738]" />
                  )}
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate max-w-full">{shortLabel}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className={`relative flex flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors ${
                isMoreActive || sidebarOpen ? 'text-[#A74738]' : 'text-[#77736D]'
              }`}
            >
              {isMoreActive && (
                <span className="absolute top-0 h-0.5 w-8 rounded-b-full bg-[#A74738]" />
              )}
              <LayoutGrid className="h-5 w-5 shrink-0" />
              <span>Lainnya</span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
