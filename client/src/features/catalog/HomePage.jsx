import { useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { HeroCarousel } from '../../components/home/HeroCarousel.jsx';
import { PromoStrip } from '../../components/home/PromoStrip.jsx';
import { PictureCategoryTiles } from '../../components/home/PictureCategoryTiles.jsx';
import { ProductRail } from '../../components/product/ProductRail.jsx';
import { ProductCardSkeleton, Skeleton } from '../../components/ui/Skeleton.jsx';
import { ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { fetchCategories, fetchHomeSections } from './catalogSlice.js';
import { fetchSettings } from '../store/storeSlice.js';

const VIEW_ALL = {
  'best-sellers': '/products?sort=popular',
  'special-offers': '/products?sort=discount',
  'fresh-arrivals': '/products?sort=newest',
  popular: '/products?sort=popular',
};

export default function HomePage() {
  const dispatch = useDispatch();
  const { t } = useTranslation('catalog');
  const errorText = useErrorText();
  const home = useSelector((s) => s.catalog.home);
  const categories = useSelector((s) => s.catalog.categories);
  const settings = useSelector((s) => s.store.settings);
  const settingsStatus = useSelector((s) => s.store.status);

  useEffect(() => {
    document.title = t('common:homeTitle');
  }, [t]);
  useEffect(() => {
    if (home.status === 'idle') dispatch(fetchHomeSections());
  }, [dispatch, home.status]);

  const allProducts = useMemo(() => home.items.flatMap((s) => s.products), [home.items]);
  const artFor = (banner) => {
    const slug = banner.ctaLink?.startsWith('/category/') ? banner.ctaLink.split('/')[2] : null;
    const seen = new Set();
    const pool = allProducts.filter((p) => p.image && (!slug || p.category?.slug === slug) && !seen.has(p.id) && seen.add(p.id));
    return pool.length >= 3 ? pool : allProducts.filter((p) => p.image);
  };

  const retry = () => {
    dispatch(fetchHomeSections());
    dispatch(fetchCategories());
    dispatch(fetchSettings());
  };

  if (home.status === 'failed' && settingsStatus === 'failed') {
    return (
      <div className="container-page py-10">
        <ErrorState message={home.error ? errorText(home.error) : t('common:couldNotLoadStore')} onRetry={retry} />
      </div>
    );
  }

  return (
    <div className="container-page space-y-2 pt-3 sm:pt-5">
      {/* Picture-first navigation comes before promotions (§23.4) */}
      {categories.status === 'failed' ? (
        <div className="py-5">
          <ErrorState message={errorText(categories.error)} onRetry={() => dispatch(fetchCategories())} />
        </div>
      ) : (
        <PictureCategoryTiles categories={categories.items} loading={categories.status !== 'succeeded'} />
      )}

      <div className="pt-2">
        {settings?.banners?.length ? (
          <HeroCarousel banners={settings.banners} artFor={artFor} />
        ) : (
          <Skeleton className="h-[220px] w-full rounded-3xl sm:h-[280px] lg:h-[320px]" />
        )}
      </div>

      <div className="pt-4">
        <PromoStrip />
      </div>

      {home.status === 'failed' && <ErrorState message={errorText(home.error)} onRetry={() => dispatch(fetchHomeSections())} />}
      {(home.status === 'loading' || home.status === 'idle') &&
        [0, 1].map((k) => (
          <div key={k} className="py-6">
            <Skeleton className="mb-4 h-6 w-48" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className={i > 1 ? 'hidden sm:block' : ''}>
                  <ProductCardSkeleton />
                </div>
              ))}
            </div>
          </div>
        ))}
      {home.status === 'succeeded' &&
        home.items.map((section) => (
          <ProductRail
            key={section.key}
            title={t(`sections.${section.key}.title`, { defaultValue: section.title })}
            subtitle={t(`sections.${section.key}.subtitle`, { defaultValue: section.subtitle })}
            products={section.products}
            viewAllHref={VIEW_ALL[section.key]}
          />
        ))}
    </div>
  );
}
