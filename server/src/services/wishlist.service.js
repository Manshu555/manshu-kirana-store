import { Wishlist, WISHLIST_MAX } from '../models/Wishlist.js';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { toProductCardDTO } from './catalog.service.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Loads the authenticated user's persistent wishlist with current product DTOs
 * (preserving both packaged and loose variants). Deleted or inactive products
 * are safely excluded from `items` and reported in `unavailableIds`.
 */
export async function getWishlist(userId) {
  const wishlist = await Wishlist.findOne({ user: userId }).lean();
  const savedIds = (wishlist?.products || []).map(String);
  if (savedIds.length === 0) {
    return { ids: [], items: [], unavailableIds: [], unavailableCount: 0 };
  }

  const [settings, products] = await Promise.all([
    StoreSettings.get(),
    Product.find({ _id: { $in: wishlist.products } })
      .populate('category', 'name nameHi slug color icon isActive')
      .lean(),
  ]);

  const byId = new Map(products.map((p) => [String(p._id), p]));
  const items = [];
  const ids = [];
  const unavailableIds = [];

  for (const id of savedIds) {
    const p = byId.get(id);
    const activeVariants = (p?.variants || []).filter((v) => v.isActive);
    if (!p || !p.isActive || !p.category?.isActive || activeVariants.length === 0) {
      unavailableIds.push(id);
      continue;
    }
    const dto = toProductCardDTO(
      { ...p, variants: activeVariants },
      settings.defaultLowStockThreshold,
      settings.defaultLooseLowStock,
    );
    items.push(dto);
    ids.push(dto.id);
  }

  return {
    ids,
    items,
    unavailableIds,
    unavailableCount: unavailableIds.length,
  };
}

/**
 * Adds an active product (packaged or loose) to the user's wishlist.
 * Uses $addToSet so duplicate or concurrent requests never create duplicates.
 */
export async function addToWishlist(userId, productId) {
  const product = await Product.findOne({ _id: productId, isActive: true })
    .populate('category', 'isActive')
    .lean();

  if (!product || !product.category?.isActive || !(product.variants || []).some((v) => v.isActive)) {
    throw ApiError.notFound('Product not found or unavailable', 'PRODUCT_NOT_FOUND');
  }

  const existing = await Wishlist.findOne({ user: userId }).select('products').lean();
  const alreadySaved = (existing?.products || []).some((id) => String(id) === String(product._id));
  if (!alreadySaved && (existing?.products?.length || 0) >= WISHLIST_MAX) {
    throw ApiError.coded(400, 'WISHLIST_FULL', `Wishlist cannot exceed ${WISHLIST_MAX} items`, {
      max: WISHLIST_MAX,
    });
  }

  try {
    await Wishlist.findOneAndUpdate(
      { user: userId },
      { $addToSet: { products: product._id } },
      { upsert: true, returnDocument: 'after' },
    );
  } catch (err) {
    if (err?.code === 11000) {
      await Wishlist.findOneAndUpdate(
        { user: userId },
        { $addToSet: { products: product._id } },
        { returnDocument: 'after' },
      );
    } else {
      throw err;
    }
  }

  return getWishlist(userId);
}

/**
 * Removes a product ID from the user's wishlist (idempotent; also safely removes
 * products that were later deleted or made inactive).
 */
export async function removeFromWishlist(userId, productId) {
  await Wishlist.findOneAndUpdate(
    { user: userId },
    { $pull: { products: productId } },
    { returnDocument: 'after' },
  );
  return getWishlist(userId);
}
