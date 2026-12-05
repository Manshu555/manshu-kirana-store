import { pricePerDisplayUnit } from '@mks/shared/pricing';

/** Shapes product documents for the storefront (never exposes internal fields). */

const DEFAULT_LOOSE_LOW_STOCK = { g: 2000, ml: 2000, piece: 20 };

export function stockStatus(variant, defaultThreshold = 5, defaultLooseLowStock = DEFAULT_LOOSE_LOW_STOCK) {
  if (!variant.isActive || variant.stock <= 0) return 'out_of_stock';
  if ((variant.kind || 'packaged') === 'loose' && variant.loose) {
    if (variant.stock < variant.loose.minQty) return 'out_of_stock';
    const threshold = variant.lowStockThreshold ?? defaultLooseLowStock?.[variant.loose.baseUnit] ?? 2000;
    return variant.stock <= threshold ? 'low_stock' : 'in_stock';
  }
  const threshold = variant.lowStockThreshold ?? defaultThreshold;
  return variant.stock <= threshold ? 'low_stock' : 'in_stock';
}

export function toVariantDTO(v, defaultThreshold = 5, defaultLooseLowStock = DEFAULT_LOOSE_LOW_STOCK) {
  const kind = v.kind || 'packaged';
  const status = stockStatus(v, defaultThreshold, defaultLooseLowStock);
  if (kind === 'loose' && v.loose) {
    const loose = {
      baseUnit: v.loose.baseUnit,
      displayUnit: v.loose.displayUnit,
      rate: { pricePaise: v.loose.rate.pricePaise, perQty: v.loose.rate.perQty },
      mrpRate: v.loose.mrpRate ? { pricePaise: v.loose.mrpRate.pricePaise, perQty: v.loose.mrpRate.perQty } : null,
      minQty: v.loose.minQty,
      stepQty: v.loose.stepQty,
      maxQty: v.loose.maxQty,
      presetQtys: [...(v.loose.presetQtys || [])],
      allowCustomQty: v.loose.allowCustomQty !== false,
    };
    const price = pricePerDisplayUnit(loose, 'rate');
    const mrp = pricePerDisplayUnit(loose, 'mrp') ?? price;
    return {
      id: String(v._id),
      kind: 'loose',
      label: v.label || `1 ${loose.displayUnit}`,
      unit: loose.displayUnit,
      unitValue: 1,
      sku: v.sku,
      mrp,
      price,
      discountPct: mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0,
      stock: v.isActive ? v.stock : 0,
      stockUnit: loose.baseUnit,
      stockStatus: status,
      loose,
    };
  }
  return {
    id: String(v._id),
    kind: 'packaged',
    label: v.label,
    unit: v.unit,
    unitValue: v.unitValue,
    sku: v.sku,
    mrp: v.mrp,
    price: v.price,
    discountPct: v.mrp > 0 ? Math.round(((v.mrp - v.price) / v.mrp) * 100) : 0,
    stock: v.isActive ? v.stock : 0,
    stockUnit: 'pack',
    stockStatus: status,
  };
}

export function toProductCardDTO(p, defaultThreshold = 5, defaultLooseLowStock = DEFAULT_LOOSE_LOW_STOCK) {
  const variants = (p.variants || [])
    .filter((v) => v.isActive)
    .map((v) => toVariantDTO(v, defaultThreshold, defaultLooseLowStock));
  // Default selection: first variant in stock, else the first one
  const defaultVariant = variants.find((v) => v.stockStatus !== 'out_of_stock') || variants[0] || null;
  return {
    id: String(p._id),
    name: p.name,
    nameHi: p.nameHi || '',
    slug: p.slug,
    brand: p.brand,
    category:
      p.category && typeof p.category === 'object' && p.category.slug
        ? {
            id: String(p.category._id),
            name: p.category.name,
            nameHi: p.category.nameHi || '',
            slug: p.category.slug,
            color: p.category.color,
            icon: p.category.icon || '',
          }
        : null,
    image: p.images?.[0]?.url || '',
    imageAltEn: p.images?.[0]?.altEn || '',
    imageAltHi: p.images?.[0]?.altHi || '',
    variants,
    defaultVariantId: defaultVariant?.id || null,
    // Only show ratings backed by genuine reviews
    rating: p.ratingCount > 0 ? { avg: Math.round(p.ratingAvg * 10) / 10, count: p.ratingCount } : null,
    inStock: variants.some((v) => v.stockStatus !== 'out_of_stock'),
  };
}

const UNIT_NAMES = { kg: 'kg', g: 'g', l: 'litre', ml: 'ml', packet: 'packet', piece: 'piece', dozen: 'dozen', pack: 'pack' };

/** Price per standard unit (₹/kg, ₹/litre, ₹/piece) for comparing pack sizes. Paise. */
export function unitPrice(v) {
  if ((v.kind || 'packaged') === 'loose' && v.loose) {
    const per = v.loose.displayUnit === 'l' ? 'litre' : v.loose.displayUnit;
    return { per, value: pricePerDisplayUnit(v.loose, 'rate') };
  }
  if (!v.unitValue) return null;
  if (v.unit === 'g') return { per: 'kg', value: Math.round((v.price / v.unitValue) * 1000) };
  if (v.unit === 'kg') return { per: 'kg', value: Math.round(v.price / v.unitValue) };
  if (v.unit === 'ml') return { per: 'litre', value: Math.round((v.price / v.unitValue) * 1000) };
  if (v.unit === 'l') return { per: 'litre', value: Math.round(v.price / v.unitValue) };
  if (v.unit === 'piece' && v.unitValue > 1) return { per: 'piece', value: Math.round(v.price / v.unitValue) };
  return null;
}

export function toProductDetailDTO(p, defaultThreshold = 5, defaultLooseLowStock = DEFAULT_LOOSE_LOW_STOCK) {
  const card = toProductCardDTO(p, defaultThreshold, defaultLooseLowStock);
  const byId = new Map((p.variants || []).map((v) => [String(v._id), v]));
  return {
    ...card,
    category: p.category
      ? { id: String(p.category._id), name: p.category.name, nameHi: p.category.nameHi || '', slug: p.category.slug, color: p.category.color, icon: p.category.icon }
      : null,
    description: p.description,
    descriptionHi: p.descriptionHi || '',
    imageAlts: (p.images || []).map((i) => ({ en: i.altEn || '', hi: i.altHi || '' })),
    images: (p.images || []).map((i) => i.url),
    tags: p.tags || [],
    variants: card.variants.map((v) => ({
      ...v,
      unitName: UNIT_NAMES[v.unit] || v.unit,
      unitPrice: unitPrice(byId.get(v.id)),
    })),
  };
}
