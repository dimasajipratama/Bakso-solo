export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Menunggu Pembayaran',
  processing: 'Sedang Diproses',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};

export const ORDER_FILTER_OPTIONS = [
  { value: 'all', label: 'Semua' },
  { value: 'pending', label: 'Menunggu Pembayaran' },
  { value: 'processing', label: 'Sedang Diproses' },
  { value: 'completed', label: 'Selesai' },
  { value: 'cancelled', label: 'Dibatalkan' },
] as const;

export function getOrderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

export function getRemainingSeconds(
  processingStartedAt: string | null | undefined,
  durationSeconds = 300,
  nowMs = Date.now(),
): number {
  if (!processingStartedAt) return 0;
  const startMs = new Date(processingStartedAt).getTime();
  if (Number.isNaN(startMs)) return 0;
  const endMs = startMs + durationSeconds * 1000;
  return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatJakartaTime(isoString: string | null | undefined): string {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
