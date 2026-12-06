import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { cn } from '../../utils/format.js';

const BUNDLED_CATEGORY_TILES = new Set([
  'fresh-vegetables',
  'fruits-vegetables',
  'dairy-bakery',
  'atta-rice-dal',
  'oil-masala',
  'snacks-namkeen',
  'beverages',
  'personal-care',
  'household',
  'frozen-food',
  'baby-care',
]);

function resolveTilePhotoUrl(c) {
  if (c.tile?.url) return c.tile.url;
  if (c.image) return c.image;
  if (BUNDLED_CATEGORY_TILES.has(c.slug)) return `/images/categories/${c.slug}.jpg`;
  return null;
}

/**
 * Circular picture-first category cards (§23.4): a circular photo medallion, short
 * label in the current language with the other language underneath.
 */
function Tile({ c, lng, chain }) {
  const [failed, setFailed] = useState(false);
  const showSecond = useSelector((s) => s.store.settings?.showSecondLanguageOnTiles !== false);
  const en = c.shortLabel || c.name;
  const hi = c.shortLabelHi || c.nameHi || '';
  const primary = lng === 'hi' && hi ? hi : en;
  const secondary = lng === 'hi' ? en : hi;
  const rawPhoto = resolveTilePhotoUrl(c);
  const photo = rawPhoto && !failed ? rawPhoto : null;

  return (
    <Link
      to={`/category/${c.slug}`}
      data-testid="category-tile"
      className={cn(
        'group relative flex min-h-[164px] flex-col items-center justify-start rounded-3xl bg-white px-2.5 py-3.5 text-center shadow-[var(--shadow-card)] ring-1 ring-ink-100 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:ring-0',
        chain && 'w-[144px] shrink-0 snap-start sm:w-[154px]',
      )}
    >
      <span
        className="relative grid h-24 w-24 shrink-0 place-items-center rounded-full p-1.5 shadow-inner sm:h-28 sm:w-28"
        style={{ backgroundColor: c.color }}
      >
        <span className="grid h-full w-full place-items-center overflow-hidden rounded-full bg-white ring-2 ring-white">
          {photo ? (
            <img
              src={photo}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <CategoryIcon name={c.icon} className="h-12 w-12 text-brand-700" strokeWidth={1.5} />
          )}
        </span>
      </span>
      <span className="mt-2.5 px-1 text-center">
        <span lang={lng === 'hi' && hi ? 'hi' : 'en'} className="block text-[15px] font-bold leading-snug text-ink-900">
          {primary}
        </span>
        {showSecond && secondary && secondary !== primary && (
          <span lang={lng === 'hi' ? 'en' : 'hi'} className="block text-xs leading-snug text-ink-500" aria-hidden="true">
            {secondary}
          </span>
        )}
      </span>
    </Link>
  );
}

export function PictureCategoryTiles({ categories, loading, title, layout = 'chain' }) {
  const { t, i18n } = useTranslation('catalog');
  const railRef = useRef(null);
  const shown = categories.filter((c) => c.showOnHome !== false).sort((a, b) => (a.homeOrder || 0) - (b.homeOrder || 0));
  const heading = title || t('tiles.heading');
  const isChain = layout === 'chain';

  const scrollCircular = (dir) => {
    const el = railRef.current;
    if (!el) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    if (max <= 4) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const behavior = reduce ? 'auto' : 'smooth';
    if (dir > 0 && el.scrollLeft >= max - 8) {
      el.scrollTo({ left: 0, behavior });
    } else if (dir < 0 && el.scrollLeft <= 8) {
      el.scrollTo({ left: max, behavior });
    } else {
      el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.72), behavior });
    }
  };

  return (
    <section className="py-4 sm:py-5" aria-labelledby="picture-categories">
      <div className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
        <h2 id="picture-categories" className="text-xl font-extrabold">
          {heading}
        </h2>
        {isChain && !loading && shown.length > 2 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollCircular(-1)}
              className="grid h-11 w-11 place-items-center rounded-full border border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50"
              aria-label={t('common:scrollLeft', { title: heading })}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollCircular(1)}
              className="grid h-11 w-11 place-items-center rounded-full border border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50"
              aria-label={t('common:scrollRight', { title: heading })}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {isChain ? (
        <div ref={railRef} className="scrollbar-none -mx-1 flex snap-x gap-3 overflow-x-auto scroll-smooth px-1 py-1">
          {loading
            ? Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="min-h-[164px] w-[144px] shrink-0 rounded-3xl sm:w-[154px]" />
              ))
            : shown.map((c) => <Tile key={c.id} c={c} lng={i18n.language} chain />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {loading
            ? Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="min-h-[164px] w-full rounded-3xl" />)
            : shown.map((c) => <Tile key={c.id} c={c} lng={i18n.language} chain={false} />)}
        </div>
      )}
    </section>
  );
}
