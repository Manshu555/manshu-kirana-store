import { useState } from 'react';
import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';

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
 * Picture-first category cards (§23.4): a real product photo, an icon badge and a short
 * label in the current language with the other language underneath. Each card is one
 * link whose accessible name is the label; the photo is decorative (alt="").
 */
function Tile({ c, lng }) {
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
      className="group relative flex min-h-[148px] flex-col overflow-hidden rounded-2xl bg-white shadow-[var(--shadow-card)] ring-1 ring-ink-100 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] focus-visible:ring-0"
    >
      <span className="relative grid flex-1 place-items-center" style={{ backgroundColor: c.color }}>
        {photo ? (
          <img
            src={photo}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="absolute inset-0 h-full w-full object-contain p-3 mix-blend-multiply transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <CategoryIcon name={c.icon} className="h-14 w-14 text-brand-700" strokeWidth={1.5} />
        )}
        <span className="absolute left-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-white text-brand-700 shadow-sm" aria-hidden="true">
          <CategoryIcon name={c.icon} className="h-5 w-5" />
        </span>
      </span>
      <span className="px-2.5 py-2 text-center">
        <span lang={lng === 'hi' && hi ? 'hi' : 'en'} className="block text-base font-bold leading-snug text-ink-900">
          {primary}
        </span>
        {showSecond && secondary && secondary !== primary && (
          <span lang={lng === 'hi' ? 'en' : 'hi'} className="block text-sm leading-snug text-ink-500" aria-hidden="true">
            {secondary}
          </span>
        )}
      </span>
    </Link>
  );
}

export function PictureCategoryTiles({ categories, loading, title }) {
  const { t, i18n } = useTranslation('catalog');
  const shown = categories.filter((c) => c.showOnHome !== false).sort((a, b) => (a.homeOrder || 0) - (b.homeOrder || 0));
  return (
    <section className="py-4 sm:py-5" aria-labelledby="picture-categories">
      <h2 id="picture-categories" className="mb-3 text-xl font-extrabold sm:mb-4">
        {title || t('tiles.heading')}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {loading
          ? Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="min-h-[148px] w-full rounded-2xl" />)
          : shown.map((c) => <Tile key={c.id} c={c} lng={i18n.language} />)}
      </div>
    </section>
  );
}
