import { LoaderCircle } from 'lucide-react';
import { cn } from '../../utils/format.js';

// brand-700 behind white text meets WCAG AA (≈6.6:1); brand-600 is for large text, icons and borders only (§7)
const variants = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900 shadow-sm',
  secondary: 'bg-white text-ink-900 border border-ink-200 hover:border-ink-300 hover:bg-ink-100/40',
  outline: 'border-2 border-brand-700 text-brand-700 bg-white hover:bg-brand-50',
  ghost: 'text-ink-700 hover:bg-ink-100',
  light: 'bg-white text-brand-800 hover:bg-brand-50 shadow-sm',
};
// Every size meets the 44px minimum tap target; md/lg meet the 48px primary target (§7)
const sizes = {
  sm: 'min-h-11 px-3 text-sm gap-1.5 rounded-xl',
  md: 'min-h-12 px-4 text-[15px] gap-2 rounded-xl',
  lg: 'min-h-12 px-6 text-base gap-2 rounded-xl',
};

export function Button({ as: Comp = 'button', variant = 'primary', size = 'md', loading = false, className, children, disabled, ...props }) {
  return (
    <Comp
      className={cn(
        'inline-flex items-center justify-center text-center font-semibold transition-colors duration-150 select-none',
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
