import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { PictureCategoryTiles } from '../../components/home/PictureCategoryTiles.jsx';
import { ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';

export default function CategoriesPage() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const categories = useSelector((s) => s.catalog.categories);
  useEffect(() => {
    document.title = t('pageTitle', { title: t('categories') });
  }, [t]);
  return (
    <div className="container-page py-4">
      <h1 className="sr-only">{t('categories')}</h1>
      {categories.status === 'failed' ? (
        <ErrorState message={errorText(categories.error)} />
      ) : (
        <PictureCategoryTiles categories={categories.items} loading={categories.status !== 'succeeded'} title={t('categories')} layout="grid" />
      )}
    </div>
  );
}
