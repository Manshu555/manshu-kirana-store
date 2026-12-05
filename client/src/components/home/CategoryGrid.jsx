import { Link } from 'react-router';
import { useState } from 'react';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';

function Tile({ c }) {
  const [failed, setFailed] = useState(false);
  return (
    <Link
      to={`/category/${c.slug}`}
      className="group flex flex-col items-center rounded-2xl p-2 text-center transition hover:-translate-y-0.5"
    >
      <span
        className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-2xl ring-1 ring-black/[0.03] transition group-hover:shadow-[var(--shadow-lift)]"
        style={{ backgroundColor: c.color }}
      >
        {c.image && !failed ? (
          <img src={c.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
        ) : (
          <CategoryIcon name={c.icon} className="h-10 w-10 text-brand-700 sm:h-12 sm:w-12" strokeWidth={1.6} />
        )}
      </span>
      <span className="mt-2 line-clamp-2 text-[13px] font-semibold leading-tight text-ink-900 sm:text-sm">{c.name}</span>
    </Link>
  );
}

export function CategoryGrid({ categories, loading }) {
  return (
    <section className="py-5 sm:py-6" aria-labelledby="shop-by-category">
      <h2 id="shop-by-category" className="mb-3 text-lg font-extrabold sm:mb-4 sm:text-xl">
        Shop by category
      </h2>
      <div className="grid grid-cols-4 gap-1 sm:grid-cols-5 sm:gap-2 lg:grid-cols-10">
        {loading
          ? Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="p-2">
                <Skeleton className="aspect-square w-full rounded-2xl" />
                <Skeleton className="mx-auto mt-2 h-3 w-3/4" />
              </div>
            ))
          : categories.map((c) => <Tile key={c.id} c={c} />)}
      </div>
    </section>
  );
}
