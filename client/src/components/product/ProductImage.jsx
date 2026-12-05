import { useState } from 'react';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { resolveProductFallbackIcon } from '../ui/GroceryIcons.jsx';
import { cn } from '../../utils/format.js';

/**
 * Product photo on a soft category-tinted backdrop. Falls back to the category
 * icon + product name when the image is missing or fails to load.
 */
export function ProductImage({ src, alt, label, tint = '#EEF8F0', icon = 'ShoppingBasket', className, imgClassName, size = 'md' }) {
  const [failed, setFailed] = useState(false);
  const showImg = src && !failed;
  return (
    <div className={cn('relative overflow-hidden', className)} style={{ backgroundColor: tint }}>
      {showImg ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={cn('h-full w-full object-contain mix-blend-multiply', size === 'sm' ? 'p-1' : 'p-4', imgClassName)}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-brand-700/80">
          <CategoryIcon
            name={resolveProductFallbackIcon(label || alt, icon)}
            className={size === 'sm' ? 'h-6 w-6' : 'h-14 w-14'}
          />
          {size !== 'sm' && (
            <span className="line-clamp-2 px-3 text-center font-display text-xs font-semibold text-ink-700">{label || alt}</span>
          )}
        </div>
      )}
    </div>
  );
}
