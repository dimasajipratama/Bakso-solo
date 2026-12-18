import React from 'react';
import { X } from 'lucide-react';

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
          <p className="mt-0.5 text-[13px] text-[#77736D]">{description}</p>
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
      className={`rounded-md border border-[#E9E6E0] bg-white ${className}`}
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
      className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${styles[variant]}`}
    >
      {children}
    </span>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
}) {
  const variants: Record<string, string> = {
    primary:
      'bg-[#A74738] text-white hover:bg-[#8F3B2E] disabled:bg-[#D6B0AC]',
    secondary:
      'border border-[#D8D3CA] bg-white text-[#242424] hover:bg-[#F7F6F2] disabled:text-[#96918A]',
    danger:
      'bg-[#A32D2C] text-white hover:bg-[#882322] disabled:bg-[#DBA8A8]',
    ghost:
      'text-[#77736D] hover:bg-[#F1EFEA] hover:text-[#242424]',
  };

  const sizes: Record<string, string> = {
    sm: 'min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs',
    md: 'min-h-[44px] sm:min-h-0 px-3.5 py-2 text-[14px] sm:text-[13px]',
  };

  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[#A74738]/20 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="fixed inset-0 bg-[#242424]/40 transition-opacity"
        onClick={onClose}
      />
      <div className="relative z-10 flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-[#E9E6E0] bg-white shadow-lg sm:max-h-[85vh] sm:max-w-md sm:rounded-md sm:shadow-md">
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
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#96918A] hover:bg-[#F1EFEA] hover:text-[#242424] sm:h-7 sm:w-7"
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
