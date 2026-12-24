import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-white border border-brand hover:bg-brand-hover disabled:opacity-50',
  secondary:
    'bg-surface text-ink border border-line-strong hover:bg-surface-subtle disabled:opacity-50',
  ghost:
    'bg-transparent text-ink-secondary border border-transparent hover:bg-surface-subtle hover:text-ink disabled:opacity-50',
  danger:
    'bg-danger-soft text-danger border border-danger/40 hover:bg-danger hover:text-white disabled:opacity-50',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-4 py-2 text-sm font-medium gap-2',
  sm: 'min-h-11 sm:min-h-9 px-3 py-1.5 text-sm font-medium gap-1.5',
  icon: 'min-h-11 min-w-11 p-2',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex max-w-full shrink-0 cursor-pointer items-center justify-center rounded-md text-center leading-snug transition-colors disabled:cursor-not-allowed [&>svg]:shrink-0 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
