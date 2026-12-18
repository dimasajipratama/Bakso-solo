import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, BookOpen } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { formatIDR, formatDate } from '@/lib/format';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui';

export function AccountingPage() {
  const { businessId } = useAuth();
  const [tab, setTab] = useState<'trial_balance' | 'journals' | 'coa'>('trial_balance');

  const { data: trialBalance, isLoading: tbLoading, isError: tbIsError, error: tbError } = useQuery({
    queryKey: ['trial-balance', businessId],
    enabled: !!businessId && tab === 'trial_balance',
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_trial_balance', {
        p_business_id: businessId,
      });
      if (error) throw error;
      return data as Array<{
        account_id: string;
        code: string;
        name: string;
        account_type: string;
        total_debit: number;
        total_credit: number;
        balance: number;
      }>;
    },
  });

  const { data: journals, isLoading: jrnLoading, isError: jrnIsError, error: jrnError } = useQuery({
    queryKey: ['journals', businessId],
    enabled: !!businessId && tab === 'journals',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('journal_entries')
        .select('*, journal_lines(id, debit, credit, description, accounts(code, name))')
        .eq('business_id', businessId!)
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
  });

  const { data: accounts, isLoading: coaLoading, isError: coaIsError, error: coaError } = useQuery({
    queryKey: ['accounts', businessId],
    enabled: !!businessId && tab === 'coa',
    queryFn: async () => {
      const { data, error } = await supabase
        .from('accounts')
        .select('*')
        .eq('business_id', businessId!)
        .order('code');
      if (error) throw error;
      return data;
    },
  });

  const activeError =
    (tab === 'trial_balance' && tbIsError ? tbError : null) ||
    (tab === 'journals' && jrnIsError ? jrnError : null) ||
    (tab === 'coa' && coaIsError ? coaError : null);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Akuntansi (Double-Entry)"
        description="Neraca Saldo, Jurnal Umum, dan Chart of Accounts"
      />

      <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'trial_balance', label: 'Neraca Saldo' },
          { id: 'journals', label: 'Jurnal Umum' },
          { id: 'coa', label: 'Chart of Accounts' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === t.id
                ? 'bg-[#A74738] text-white'
                : 'border border-[#E9E6E0] bg-white text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Gagal memuat data akuntansi: {(activeError as Error)?.message ?? 'Terjadi kesalahan'}</span>
        </div>
      )}

      {tab === 'trial_balance' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                <tr>
                  <th className="px-4 py-2.5">Kode</th>
                  <th className="px-4 py-2.5">Nama Akun</th>
                  <th className="px-4 py-2.5">Tipe</th>
                  <th className="px-4 py-2.5 text-right">Debit</th>
                  <th className="px-4 py-2.5 text-right">Kredit</th>
                  <th className="px-4 py-2.5 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9E6E0]">
                {tbLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#96918A]">
                      Memuat neraca saldo...
                    </td>
                  </tr>
                ) : (trialBalance ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState
                        icon={BookOpen}
                        title="Belum ada data neraca saldo"
                        description="Jurnal transaksi akan otomatis membentuk neraca saldo."
                      />
                    </td>
                  </tr>
                ) : (
                  trialBalance?.map((row) => (
                    <tr key={row.account_id} className="transition-colors hover:bg-[#F7F6F2]/70">
                      <td className="px-4 py-2.5 font-mono text-xs text-[#77736D]">
                        {row.code}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#242424]">{row.name}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant="neutral">{row.account_type}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                        {formatIDR(row.total_debit)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#77736D] tabular-nums">
                        {formatIDR(row.total_credit)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium text-[#242424] tabular-nums">
                        {formatIDR(row.balance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'journals' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                <tr>
                  <th className="px-4 py-2.5">No. Jurnal</th>
                  <th className="px-4 py-2.5">Tanggal</th>
                  <th className="px-4 py-2.5">Sumber</th>
                  <th className="px-4 py-2.5">Deskripsi</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9E6E0]">
                {jrnLoading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#96918A]">
                      Memuat jurnal...
                    </td>
                  </tr>
                ) : (journals ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState
                        icon={BookOpen}
                        title="Belum ada jurnal umum"
                        description="Entri jurnal otomatis dari transaksi akan muncul di sini."
                      />
                    </td>
                  </tr>
                ) : (
                  journals?.map((j) => (
                    <tr key={j.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#242424]">
                        {j.entry_number}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-[#96918A] tabular-nums">
                        {formatDate(j.entry_date)}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium uppercase text-[#77736D]">
                        {j.source_type}
                      </td>
                      <td className="px-4 py-2.5 text-[#77736D]">{j.description}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={j.status === 'posted' ? 'success' : 'neutral'}>
                          {j.status}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'coa' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#E9E6E0] bg-[#F7F6F2] text-[11px] font-semibold uppercase tracking-wider text-[#77736D]">
                <tr>
                  <th className="px-4 py-2.5">Kode</th>
                  <th className="px-4 py-2.5">Nama Akun</th>
                  <th className="px-4 py-2.5">Tipe</th>
                  <th className="px-4 py-2.5">Saldo Normal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9E6E0]">
                {coaLoading ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-[#96918A]">
                      Memuat akun...
                    </td>
                  </tr>
                ) : (accounts ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4}>
                      <EmptyState
                        icon={BookOpen}
                        title="Belum ada Chart of Accounts"
                        description="Daftar akun akuntansi akan tampil di sini."
                      />
                    </td>
                  </tr>
                ) : (
                  accounts?.map((acc) => (
                    <tr key={acc.id} className="transition-colors hover:bg-[#F7F6F2]/70">
                      <td className="px-4 py-2.5 font-mono text-xs text-[#77736D]">
                        {acc.code}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#242424]">{acc.name}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant="neutral">{acc.account_type}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium uppercase text-[#77736D]">
                        {acc.normal_balance}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
