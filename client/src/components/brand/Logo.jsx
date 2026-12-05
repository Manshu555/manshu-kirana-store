import { cn } from '../../utils/format.js';

/** Original Manshu Kirana Store mark: a basket whose handle sprouts a leaf. */
export function LogoMark({ className = 'h-10 w-10' }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="11" fill="#1F8A3B" />
      <path d="M12.5 19c0-6.2 15-6.2 15 0" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M23.2 12.6c.4-3.6 3.4-5.6 7.3-5.4-.2 3.9-3.1 6.3-7.3 5.4z" fill="#A6E38A" />
      <path d="M23.2 12.6c1.6-1.6 3.4-2.9 5.4-3.7" fill="none" stroke="#1F8A3B" strokeWidth=".9" strokeLinecap="round" />
      <path d="M8.5 18.5h23a1 1 0 0 1 1 1.2l-2.6 11a2.4 2.4 0 0 1-2.3 1.8H12.4a2.4 2.4 0 0 1-2.3-1.8l-2.6-11a1 1 0 0 1 1-1.2z" fill="#fff" />
      <path d="M11 23.5h18M12 27.5h16M16 19.5l.8 12M24 19.5l-.8 12M20 19.5v12" stroke="#1F8A3B" strokeWidth="1.3" strokeLinecap="round" opacity=".55" />
    </svg>
  );
}

/** `tiny`: below 400px show only the mark (the name stays for screen readers). */
export function Logo({ className, compact = false, inverted = false, tiny = false }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark className={compact ? 'h-9 w-9' : 'h-10 w-10'} />
      {tiny && <span className="sr-only min-[400px]:hidden">Manshu Kirana Store</span>}
      <span className={cn('flex-col leading-none', tiny ? 'hidden min-[400px]:flex' : 'flex')}>
        <span className={cn('font-display text-[19px] font-extrabold tracking-tight', inverted ? 'text-white' : 'text-ink-900')}>
          Manshu
        </span>
        <span className={cn('mt-0.5 text-[9.5px] font-semibold tracking-[0.22em]', inverted ? 'text-brand-100' : 'text-brand-700')}>
          KIRANA STORE
        </span>
      </span>
    </span>
  );
}
