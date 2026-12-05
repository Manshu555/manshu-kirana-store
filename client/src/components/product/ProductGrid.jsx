import { ProductCard } from './ProductCard.jsx';
import { ProductCardSkeleton } from '../ui/Skeleton.jsx';
import { useVisualMode } from '../../context/VisualModeContext.jsx';
import { cn } from '../../utils/format.js';

const LAYOUTS = {
  full: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5',
  sidebar: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4',
};

export function ProductGrid({ products, loading, skeletonCount = 12, layout = 'full', allowPictureMode = false }) {
  const { visualMode } = useVisualMode();
  const picture = allowPictureMode && visualMode;

  return (
    <div className={cn('grid gap-3', picture ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : LAYOUTS[layout])}>
      {loading
        ? Array.from({ length: skeletonCount }, (_, i) => <ProductCardSkeleton key={i} />)
        : products.map((p) => <ProductCard key={p.id} product={p} allowPictureMode={allowPictureMode} />)}
    </div>
  );
}
