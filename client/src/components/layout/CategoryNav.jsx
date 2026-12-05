import { NavLink } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Building2 } from 'lucide-react';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { useLocalized } from '../../i18n/localized.js';
import { cn } from '../../utils/format.js';

export function CategoryNav() {
  const { t } = useTranslation('nav');
  const l = useLocalized();
  const categories = useSelector((s) => s.catalog.categories.items);
  return (
    <nav aria-label={t('shopByCategory')} className="border-t border-ink-100">
      <ul className="scrollbar-none container-page flex gap-1 overflow-x-auto py-1">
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
      </ul>
    </nav>
  );
}
