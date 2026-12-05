import { useState } from 'react';
import { ShoppingBasket } from 'lucide-react';
import { cn } from '../../utils/format.js';

/**
 * Product photo on a soft category-tinted backdrop. Falls back to a tasteful
 * monogram tile if the image is missing or fails to load.
 */
export function ProductImage({ src, alt, label, tint = '#EEF8F0', className, imgClassName, size = 'md' }) {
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
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-ink-500/70">
          <ShoppingBasket className={size === 'sm' ? 'h-5 w-5' : 'h-9 w-9'} strokeWidth={1.5} aria-hidden="true" />
          {size !== 'sm' && (
            <span className="line-clamp-2 px-3 text-center font-display text-xs font-semibold text-ink-700">{label || alt}</span>
          )}
        </div>
      )}
    </div>
  );
}
