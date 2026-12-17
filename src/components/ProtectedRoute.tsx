import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

export function ProtectedRoute({ requiredPermission }: { requiredPermission?: string }) {
  const { session, loading, hasPermission } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="text-sm font-medium text-slate-600">Memuat sesi...</div>
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <h2 className="text-lg font-semibold text-slate-900">Akses Ditolak</h2>
        <p className="mt-1 text-sm text-slate-600">
          Anda tidak memiliki izin ({requiredPermission}) untuk mengakses halaman ini.
        </p>
      </div>
    );
  }

  return <Outlet />;
}
