import { useTranslation } from 'react-i18next';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { cn } from '../../utils/format.js';

/**
 * Second-level visual navigation on category pages (§23.4):
 * large picture/icon tiles for sub-types (e.g. Atta, Rice, Dal, Besan & Poha)
 * with short bilingual/localized labels so customers who read little can narrow down by tapping a picture.
 */
const SUBGROUPS = {
  'atta-rice-dal': [
    { q: 'atta', key: 'atta', icon: 'Wheat', color: '#F6ECDD', img: 'https://images.openfoodfacts.org/images/products/890/172/512/1129/front_en.30.400.jpg' },
    { q: 'rice', key: 'rice', icon: 'Wheat', color: '#EEF8F0', img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/ce/Plain_white_rice-min-min.jpg/500px-Plain_white_rice-min-min.jpg' },
    { q: 'dal', key: 'dal', icon: 'Wheat', color: '#FFF4D9', img: 'https://images.openfoodfacts.org/images/products/890/404/392/6216/front_en.5.400.jpg' },
    { q: 'besan', key: 'besan', icon: 'Wheat', color: '#FDE8D8', img: '' },
  ],
  'oil-masala': [
    { q: 'oil', key: 'oil', icon: 'Droplet', color: '#FFF4D9', img: 'https://images.openfoodfacts.org/images/products/890/600/728/0272/front_en.3.400.jpg' },
    { q: 'masala', key: 'spices', icon: 'Sparkles', color: '#FDE8D8', img: 'https://images.openfoodfacts.org/images/products/890/178/642/5006/front_en.5.400.jpg' },
    { q: 'sugar', key: 'sugarSalt', icon: 'Droplet', color: '#EEF8F0', img: 'https://images.openfoodfacts.org/images/products/890/602/690/0046/front_en.3.400.jpg' },
  ],
  'dairy-bakery': [
    { q: 'milk', key: 'milk', icon: 'Milk', color: '#E3F1F8', img: 'https://images.openfoodfacts.org/images/products/890/126/215/0064/front_en.37.400.jpg' },
    { q: 'curd', key: 'curdPaneer', icon: 'Milk', color: '#FFF4D9', img: 'https://images.openfoodfacts.org/images/products/890/164/802/2169/front_en.15.400.jpg' },
    { q: 'bread', key: 'breadEggs', icon: 'Cookie', color: '#F6ECDD', img: 'https://images.openfoodfacts.org/images/products/890/106/333/8593/front_en.3.400.jpg' },
  ],
  'fresh-vegetables': [
    { q: 'vegetable', key: 'vegetables', icon: 'Vegetables', color: '#E6F4DD', img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/88/Bright_red_tomato_and_cross_section02.jpg/500px-Bright_red_tomato_and_cross_section02.jpg' },
    { q: 'dhania', key: 'herbs', icon: 'Coriander', color: '#E6F4DD', img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b7/Bunches_of_coriander_leaves.jpg/500px-Bunches_of_coriander_leaves.jpg' },
  ],
  'fruits-vegetables': [
    { q: 'vegetable', key: 'vegetables', icon: 'Vegetables', color: '#E6F4DD', img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/88/Bright_red_tomato_and_cross_section02.jpg/500px-Bright_red_tomato_and_cross_section02.jpg' },
    { q: 'dhania', key: 'herbs', icon: 'Coriander', color: '#E6F4DD', img: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b7/Bunches_of_coriander_leaves.jpg/500px-Bunches_of_coriander_leaves.jpg' },
  ],
};

export function SubcategoryPictureBar({ categorySlug, activeSub, onSelect }) {
  const { t } = useTranslation('catalog');
  const groups = SUBGROUPS[categorySlug];
  if (!groups?.length) return null;

  return (
    <div className="mt-4" role="group" aria-label={t('subcategories.aria')}>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => onSelect(null)}
          aria-pressed={!activeSub}
          className={cn(
            'flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border-2 px-3 py-2 text-sm font-bold transition',
            !activeSub ? 'border-brand-700 bg-brand-50 text-brand-900' : 'border-ink-200 bg-white text-ink-800 hover:border-ink-300',
          )}
        >
          <span>{t('subcategories.all')}</span>
        </button>
        {groups.map((g) => {
          const active = activeSub === g.q;
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => onSelect(active ? null : g.q)}
              aria-pressed={active}
              className={cn(
                'flex min-h-[56px] items-center gap-2.5 rounded-2xl border-2 p-2 text-left transition',
                active ? 'border-brand-700 bg-brand-50 text-brand-900' : 'border-ink-200 bg-white text-ink-900 hover:border-ink-300',
              )}
            >
              <span className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl" style={{ backgroundColor: g.color }}>
                {g.img ? (
                  <img src={g.img} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain p-1 mix-blend-multiply" />
                ) : (
                  <CategoryIcon name={g.icon} className="h-5 w-5 text-brand-700" />
                )}
              </span>
              <span className="min-w-0 flex-1 text-sm font-bold leading-snug">{t(`subcategories.${g.key}`)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
