import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/hooks/useAuth';
import { NotificationProvider } from '@/hooks/useNotifications';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Layout } from '@/components/Layout';
import { LoginPage } from '@/features/auth/LoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { NewOrderPage } from '@/features/orders/NewOrderPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { PromosPage } from '@/features/promos/PromosPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { PurchasingPage } from '@/features/purchasing/PurchasingPage';
import { FinancePage } from '@/features/finance/FinancePage';
import { AccountingPage } from '@/features/accounting/AccountingPage';
import { ShiftsPage } from '@/features/shifts/ShiftsPage';
import { StaffPage } from '@/features/staff/StaffPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { AuditLogsPage } from '@/features/audit/AuditLogsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <NotificationProvider>
          <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route element={<ProtectedRoute requiredPermission="dashboard.view" />}>
                  <Route path="/dashboard" element={<DashboardPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="orders.view" />}>
                  <Route path="/orders" element={<OrdersPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="orders.create" />}>
                  <Route path="/orders/new" element={<NewOrderPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="products.view" />}>
                  <Route path="/products" element={<ProductsPage />} />
                  <Route path="/products/categories" element={<ProductsPage />} />
                  <Route path="/promos" element={<PromosPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="inventory.view" />}>
                  <Route path="/inventory" element={<InventoryPage />} />
                  <Route path="/inventory/ingredients" element={<InventoryPage />} />
                  <Route path="/inventory/movements" element={<InventoryPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="purchasing.view" />}>
                  <Route path="/purchasing" element={<PurchasingPage />} />
                  <Route path="/suppliers" element={<PurchasingPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="finance.view" />}>
                  <Route path="/finance" element={<FinancePage />} />
                  <Route path="/finance/transactions" element={<FinancePage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="accounting.view" />}>
                  <Route path="/accounting" element={<AccountingPage />} />
                  <Route path="/accounting/accounts" element={<AccountingPage />} />
                  <Route path="/accounting/journals" element={<AccountingPage />} />
                  <Route path="/accounting/trial-balance" element={<AccountingPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="shifts.open" />}>
                  <Route path="/shifts" element={<ShiftsPage />} />
                  <Route path="/shifts/history" element={<ShiftsPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="staff.view" />}>
                  <Route path="/staff" element={<StaffPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="audit.view" />}>
                  <Route path="/audit-logs" element={<AuditLogsPage />} />
                </Route>
                <Route element={<ProtectedRoute requiredPermission="settings.manage" />}>
                  <Route path="/settings" element={<SettingsPage />} />
                </Route>
              </Route>
            </Route>
          </Routes>
          </BrowserRouter>
        </NotificationProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
