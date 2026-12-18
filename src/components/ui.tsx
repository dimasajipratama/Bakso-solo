import React, { useEffect } from 'react';
import { Loader2, X, AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-[#E9E6E0] pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight text-[#242424] sm:text-xl">
          {title}
        </h1>
        {description && (
          <p className="mt-0.5 text-[13px] leading-relaxed text-[#77736D]">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-[#E9E6E0] bg-white shadow-[0_1px_2px_0_rgba(36,36,36,0.03)] ${className}`}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'slate',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'slate' | 'emerald' | 'amber' | 'rose' | 'blue' | 'brick';
}) {
  const toneClasses: Record<string, string> = {
    slate: 'bg-[#F1EFEA] text-[#77736D]',
    emerald: 'bg-[#EEF7F2] text-[#1E6B47]',
    amber: 'bg-[#FDF6E9] text-[#965D14]',
    rose: 'bg-[#FDF1F1] text-[#A32D2C]',
    blue: 'bg-[#EFF5FA] text-[#2B5B84]',
    brick: 'bg-[#FAF1EF] text-[#A74738]',
  };

  return (
    <Card className="p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#96918A]">
            {label}
          </p>
          <p className="mt-1 truncate text-lg font-semibold tracking-tight text-[#242424] tabular-nums sm:mt-1.5 sm:text-[22px]">
            {value}
          </p>
          {subtext && (
            <p className="mt-1 truncate text-xs text-[#77736D]">{subtext}</p>
          )}
        </div>
        {Icon && (
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${
              toneClasses[tone] ?? toneClasses.slate
            }`}
          >
            <Icon className="h-4 w-4" />
          </div>
        )}
      </div>
    </Card>
  );
}

export function Badge({
  children,
  variant = 'neutral',
}: {
  children: React.ReactNode;
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const styles: Record<string, string> = {
    neutral: 'bg-[#F1EFEA] text-[#4E4A44] ring-[#E9E6E0]',
    success: 'bg-[#EEF7F2] text-[#1E6B47] ring-[#CCE5D7]',
    warning: 'bg-[#FDF6E9] text-[#965D14] ring-[#F2DFBC]',
    danger: 'bg-[#FDF1F1] text-[#A32D2C] ring-[#F3D0D0]',
    info: 'bg-[#EFF5FA] text-[#2B5B84] ring-[#CFE0EE]',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${styles[variant]}`}
    >
      {children}
    </span>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  loading?: boolean;
}) {
  const variants: Record<string, string> = {
    primary:
      'bg-[#A74738] text-white hover:bg-[#8F3B2E] disabled:bg-[#D6B0AC]',
    secondary:
      'border border-[#D8D3CA] bg-white text-[#242424] hover:bg-[#F7F6F2] hover:border-[#C9C3B8] disabled:text-[#96918A]',
    danger:
      'bg-[#A32D2C] text-white hover:bg-[#882322] disabled:bg-[#DBA8A8]',
    ghost:
      'text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424] disabled:text-[#B8B2A6]',
  };

  const sizes: Record<string, string> = {
    sm: 'min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs',
    md: 'min-h-[44px] sm:min-h-0 px-3.5 py-2 text-[14px] sm:text-[13px]',
  };

  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-all duration-150 ease-out touch-manipulation select-none active:scale-[0.96] active:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A74738]/25 disabled:cursor-not-allowed disabled:active:scale-100 disabled:active:opacity-100 ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

const inputBaseClass =
  'w-full rounded-md border border-[#D8D3CA] bg-white px-3 py-2 text-[13px] text-[#242424] placeholder:text-[#96918A] transition-colors focus:border-[#A74738] focus:outline-none focus:ring-2 focus:ring-[#A74738]/15 disabled:cursor-not-allowed disabled:bg-[#F7F6F2] disabled:text-[#96918A]';

export function Input({
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputBaseClass} ${className}`} />;
}

export function Select({
  className = '',
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={`${inputBaseClass} ${className}`}>
      {children}
    </select>
  );
}

export function Textarea({
  className = '',
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputBaseClass} ${className}`} />;
}

export function FormField({
  label,
  hint,
  error,
  required,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="mb-1.5 block text-xs font-medium text-[#242424]">
        {label}
        {required && <span className="ml-0.5 text-[#A74738]">*</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[11px] text-[#A32D2C]">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[11px] text-[#77736D]">{hint}</p>
      ) : null}
    </div>
  );
}

export function AlertBanner({
  variant = 'info',
  title,
  children,
  className = '',
}: {
  variant?: 'info' | 'success' | 'warning' | 'danger';
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const styles: Record<string, { wrap: string; icon: React.ComponentType<{ className?: string }> }> = {
    info: { wrap: 'border-[#CFE0EE] bg-[#EFF5FA] text-[#2B5B84]', icon: Info },
    success: { wrap: 'border-[#CCE5D7] bg-[#EEF7F2] text-[#1E6B47]', icon: CheckCircle2 },
    warning: { wrap: 'border-[#F2DFBC] bg-[#FDF6E9] text-[#965D14]', icon: AlertTriangle },
    danger: { wrap: 'border-[#F3D0D0] bg-[#FDF1F1] text-[#A32D2C]', icon: AlertCircle },
  };
  const { wrap, icon: Icon } = styles[variant];

  return (
    <div className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${wrap} ${className}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? 'mt-0.5' : ''}>{children}</div>
      </div>
    </div>
  );
}

export function LoadingState({
  label = 'Memuat data...',
}: {
  label?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <Loader2 className="h-5 w-5 animate-spin text-[#A74738]" />
      <p className="text-xs font-medium text-[#77736D]">{label}</p>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const sizes: Record<string, string> = {
    sm: 'sm:max-w-sm',
    md: 'sm:max-w-md',
    lg: 'sm:max-w-lg',
    xl: 'sm:max-w-2xl',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="animate-ui-fade fixed inset-0 bg-[#242424]/40"
        onClick={onClose}
      />
      <div
        className={`animate-ui-modal relative z-10 flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-[#E9E6E0] bg-white shadow-lg sm:max-h-[85vh] sm:rounded-lg sm:shadow-md ${sizes[size]}`}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#D8D3CA] sm:hidden" />
        <div className="flex shrink-0 items-start justify-between border-b border-[#E9E6E0] px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="min-w-0 pr-2">
            <h2 className="text-[15px] font-semibold text-[#242424]">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-[#77736D]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[#96918A] transition-all duration-150 hover:bg-[#F1EFEA] hover:text-[#242424] active:scale-[0.94] active:bg-[#E9E6E0] sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5">
          {children}
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      {Icon && (
        <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-md bg-[#F1EFEA] text-[#96918A]">
          <Icon className="h-4 w-4" />
        </div>
      )}
      <p className="text-[13px] font-medium text-[#242424]">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-xs text-[#77736D]">{description}</p>
      )}
      {action && <div className="mt-3.5">{action}</div>}
    </div>
  );
}
