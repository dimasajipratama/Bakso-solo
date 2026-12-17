import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { Card, PageHeader } from '@/components/ui';

export function SettingsPage() {
  const { businessId } = useAuth();

  const { data: settings, isLoading } = useQuery({
    queryKey: ['business-settings', businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('business_settings')
        .select('*')
        .eq('business_id', businessId!)
        .single();
      if (error) throw error;
      return data;
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Pengaturan Bisnis"
          description="Konfigurasi operasional Bakso Solo Pojok Umah"
        />
        <div className="text-[13px] text-[#77736D]">Memuat pengaturan...</div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader
        title="Pengaturan Bisnis"
        description="Konfigurasi operasional Bakso Solo Pojok Umah"
      />

      <Card className="divide-y divide-[#E9E6E0] text-[13px]">
        <div className="flex items-center justify-between px-4 py-3.5">
          <span className="text-[#77736D]">Mata Uang</span>
          <span className="font-mono text-xs font-semibold text-[#242424]">
            {settings?.currency ?? 'IDR'}
          </span>
        </div>
        <div className="flex items-center justify-between px-4 py-3.5">
          <span className="text-[#77736D]">Zona Waktu</span>
          <span className="font-medium text-[#242424]">
            {settings?.timezone ?? 'Asia/Jakarta'}
          </span>
        </div>
        <div className="flex items-center justify-between px-4 py-3.5">
          <span className="text-[#77736D]">Wajib Shift untuk Order</span>
          <span className="font-medium text-[#242424]">
            {settings?.require_shift_for_orders ? 'Ya' : 'Tidak'}
          </span>
        </div>
        <div className="flex items-center justify-between px-4 py-3.5">
          <span className="text-[#77736D]">Footer Struk</span>
          <span className="font-medium text-[#242424]">
            {settings?.receipt_footer ?? '-'}
          </span>
        </div>
      </Card>
    </div>
  );
}
