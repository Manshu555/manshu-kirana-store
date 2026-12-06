import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Building2, ChevronLeft, ChevronRight } from 'lucide-react';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { useLocalized } from '../../i18n/localized.js';
import { cn } from '../../utils/format.js';

/** Category bar: scrolls sideways (swipe, trackpad, or the arrow buttons) when it is wider than the screen. */
export function CategoryNav() {
  const { t } = useTranslation('nav');
  const l = useLocalized();
  const categories = useSelector((s) => s.catalog.categories.items);
  const listRef = useRef(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ start: el.scrollLeft > 4, end: el.scrollLeft < max - 4 });
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return undefined;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      el.removeEventListener('scroll', measure);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, categories.length]);

  // Keep the current category visible, e.g. "Household" at the far end, without moving the page.
  const { pathname } = useLocation();
  useEffect(() => {
    const el = listRef.current;
    const active = el?.querySelector('[aria-current="page"]');
    if (!el || !active) return;
    const a = active.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const pad = 72; // room for the arrow button and its fade
    if (a.left < box.left + pad) el.scrollLeft -= box.left + pad - a.left;
    else if (a.right > box.right - pad) el.scrollLeft += a.right - (box.right - pad);
  }, [pathname, categories.length]);

  const scrollBy = (dir) => {
    const el = listRef.current;
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.7), behavior: reduce ? 'auto' : 'smooth' });
  };

  const arrow = (dir) => {
    const show = dir < 0 ? edges.start : edges.end;
    const Icon = dir < 0 ? ChevronLeft : ChevronRight;
    return (
      <div
        className={cn(
          'pointer-events-none absolute inset-y-0 z-10 flex items-center transition-opacity duration-150',
          dir < 0 ? 'left-0 bg-gradient-to-r pr-6 pl-1' : 'right-0 bg-gradient-to-l pr-1 pl-6',
          'from-white via-white/90 to-transparent',
          show ? 'opacity-100' : 'opacity-0',
        )}
        aria-hidden={!show}
      >
        <button
          type="button"
          tabIndex={show ? 0 : -1}
          onClick={() => scrollBy(dir)}
          aria-label={dir < 0 ? t('scrollCategoriesBack') : t('scrollCategoriesForward')}
          className={cn(
            'flex h-11 w-11 items-center justify-center rounded-full border border-ink-200 bg-white text-ink-700 shadow-sm hover:bg-ink-50 hover:text-ink-900',
            show ? 'pointer-events-auto' : 'pointer-events-none',
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <nav aria-label={t('shopByCategory')} className="border-t border-ink-100">
      <div className="container-page relative">
        {arrow(-1)}
        <ul ref={listRef} className="scrollbar-none flex gap-1 overflow-x-auto scroll-smooth py-1">
          {categories.map((c) => (
            <li key={c.id} className="shrink-0">
              <NavLink
                to={`/category/${c.slug}`}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold whitespace-nowrap transition',
                    isActive ? 'bg-brand-50 text-brand-800' : 'text-ink-700 hover:bg-ink-100/70 hover:text-ink-900',
                  )
                }
              >
                <CategoryIcon name={c.icon} className="h-4 w-4 text-brand-700" />
                {l(c)}
              </NavLink>
            </li>
          ))}
          {/* Wholesale sits last so everyday grocery categories come first. */}
          <li className="shrink-0">
            <NavLink
              to="/wholesale"
              className={({ isActive }) =>
                cn(
                  'flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-bold whitespace-nowrap transition',
                  isActive ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-800 hover:bg-brand-100',
                )
              }
            >
              <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {t('wholesaleBulk')}
            </NavLink>
          </li>
        </ul>
        {arrow(1)}
      </div>
    </nav>
  );
}
