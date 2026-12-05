import { LoaderCircle } from 'lucide-react';
import { cn } from '../../utils/format.js';

const variants = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 shadow-sm',
  secondary: 'bg-white text-ink-900 border border-ink-200 hover:border-ink-300 hover:bg-ink-100/40',
  outline: 'border border-brand-600 text-brand-700 bg-white hover:bg-brand-50',
  ghost: 'text-ink-700 hover:bg-ink-100',
  light: 'bg-white text-brand-800 hover:bg-brand-50 shadow-sm',
};
const sizes = {
  sm: 'h-8 px-3 text-sm gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-base gap-2 rounded-xl',
};

export function Button({ as: Comp = 'button', variant = 'primary', size = 'md', loading = false, className, children, disabled, ...props }) {
  return (
    <Comp
      className={cn(
        'inline-flex items-center justify-center font-semibold transition-colors duration-150 select-none',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={Comp === 'button' ? disabled || loading : undefined}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </Comp>
  );
}
