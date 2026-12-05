import { useRef } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { ProductCard } from './ProductCard.jsx';
import { useTranslation } from 'react-i18next';

/** Horizontally scrolling product row with arrow controls on desktop. */
export function ProductRail({ title, subtitle, products, viewAllHref }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const scroll = (dir) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  return (
    <section className="py-5 sm:py-6" aria-label={title}>
      <div className="mb-3 flex items-end justify-between gap-4 sm:mb-4">
        <div>
          <h2 className="text-lg font-extrabold text-ink-900 sm:text-xl">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[15px] text-ink-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {viewAllHref && (
            <Link to={viewAllHref} className="inline-flex min-h-11 items-center gap-1 px-1 text-[15px] font-semibold text-brand-700 hover:text-brand-800">
              {t('viewAll')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
          <div className="hidden gap-1.5 md:flex">
            <button onClick={() => scroll(-1)} className="grid h-11 w-11 place-items-center rounded-full border border-ink-200 bg-white text-ink-700 hover:border-ink-300" aria-label={t('scrollLeft', { title })}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button onClick={() => scroll(1)} className="grid h-11 w-11 place-items-center rounded-full border border-ink-200 bg-white text-ink-700 hover:border-ink-300" aria-label={t('scrollRight', { title })}>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      <div ref={ref} className="scrollbar-none -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:scroll-px-0 lg:px-0">
        {products.map((p) => (
          <div key={p.id} className="w-[44%] shrink-0 snap-start sm:w-[30%] md:w-[23%] lg:w-[18.6%] xl:w-[15.8%]">
            <ProductCard product={p} className="h-full" />
          </div>
        ))}
      </div>
    </section>
  );
}
