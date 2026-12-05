import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { ApiError } from '../utils/ApiError.js';
import { slugify } from '../utils/slugify.js';

function toAdminCategoryDTO(c, productCount = 0, childCount = 0) {
  return {
    id: String(c._id),
    name: c.name,
    nameHi: c.nameHi || '',
    slug: c.slug,
    description: c.description || '',
    descriptionHi: c.descriptionHi || '',
    shortLabel: c.shortLabel || '',
    shortLabelHi: c.shortLabelHi || '',
    tileImage: {
      url: c.tileImage?.url || '',
      publicId: c.tileImage?.publicId || '',
      altEn: c.tileImage?.altEn || '',
      altHi: c.tileImage?.altHi || '',
    },
    showOnHome: c.showOnHome !== false,
    homeOrder: c.homeOrder ?? 0,
    image: c.image || '',
    color: c.color || '#EEF8F0',
    icon: c.icon || 'ShoppingBasket',
    sortOrder: c.sortOrder ?? 0,
    parent: c.parent ? String(c.parent) : null,
    isActive: c.isActive !== false,
    productCount,
    childCount,
    createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
    updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
  };
}

export async function listAdminCategories() {
  const [categories, productCounts, childCounts] = await Promise.all([
    Category.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
    Product.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
    Category.aggregate([{ $match: { parent: { $ne: null } } }, { $group: { _id: '$parent', count: { $sum: 1 } } }]),
  ]);

  const prodMap = new Map(productCounts.map((r) => [String(r._id), r.count]));
  const childMap = new Map(childCounts.map((r) => [String(r._id), r.count]));

  return categories.map((c) => toAdminCategoryDTO(c, prodMap.get(String(c._id)) || 0, childMap.get(String(c._id)) || 0));
}

async function resolveCategorySlug(name, explicitSlug, excludeId = null) {
  const candidate = (explicitSlug || slugify(name) || 'category').toLowerCase();
  const conflict = await Category.findOne({
    slug: candidate,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select('_id')
    .lean();
  if (conflict) {
    if (explicitSlug) throw ApiError.coded(409, 'SLUG_TAKEN', 'This category slug is already in use', { slug: candidate });
    for (let i = 2; i < 100; i += 1) {
      const next = `${candidate}-${i}`;
      const exists = await Category.findOne({ slug: next, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })
        .select('_id')
        .lean();
      if (!exists) return next;
    }
    return `${candidate}-${Date.now().toString(36)}`;
  }
  return candidate;
}

async function ensureUniqueName(name, excludeId = null) {
  const conflict = await Category.findOne({
    name,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select('_id')
    .lean();
  if (conflict) {
    throw ApiError.coded(409, 'DUPLICATE', 'A category with this name already exists');
  }
}

export async function createAdminCategory(body) {
  await ensureUniqueName(body.name);
  const slug = await resolveCategorySlug(body.name, body.slug);
  let parent = null;
  if (body.parent) {
    const p = await Category.findById(body.parent).select('_id').lean();
    if (!p) throw ApiError.notFound('Parent category not found', 'CATEGORY_NOT_FOUND');
    parent = p._id;
  }

  const doc = await Category.create({
    name: body.name,
    nameHi: body.nameHi || '',
    slug,
    description: body.description || '',
    descriptionHi: body.descriptionHi || '',
    shortLabel: body.shortLabel || '',
    shortLabelHi: body.shortLabelHi || '',
    tileImage: body.tileImage || {},
    showOnHome: body.showOnHome,
    homeOrder: body.homeOrder,
    image: body.image || body.tileImage?.url || '',
    color: body.color || '#EEF8F0',
    icon: body.icon || 'ShoppingBasket',
    sortOrder: body.sortOrder,
    parent,
    isActive: body.isActive,
  });

  return toAdminCategoryDTO(doc.toObject(), 0, 0);
}

export async function updateAdminCategory(id, body) {
  const existing = await Category.findById(id);
  if (!existing) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

  if (body.name !== existing.name) {
    await ensureUniqueName(body.name, existing._id);
  }
  const slug = body.slug && body.slug !== existing.slug ? await resolveCategorySlug(body.name, body.slug, existing._id) : existing.slug;

  let parent = null;
  if (body.parent) {
    if (String(body.parent) === String(existing._id)) {
      throw ApiError.coded(400, 'VALIDATION_FAILED', 'A category cannot be its own parent');
    }
    const p = await Category.findById(body.parent).select('_id').lean();
    if (!p) throw ApiError.notFound('Parent category not found', 'CATEGORY_NOT_FOUND');
    parent = p._id;
  }

  // Block hiding a category while products still belong to it (progress.md §6.3)
  const productCount = await Product.countDocuments({ category: existing._id });
  if (body.isActive === false && productCount > 0) {
    throw ApiError.coded(
      409,
      'CATEGORY_IN_USE',
      `Cannot hide "${existing.name}" while ${productCount} product(s) use it. Move or remove those products first.`,
      { count: productCount },
    );
  }

  existing.name = body.name;
  existing.nameHi = body.nameHi || '';
  existing.slug = slug;
  existing.description = body.description || '';
  existing.descriptionHi = body.descriptionHi || '';
  existing.shortLabel = body.shortLabel || '';
  existing.shortLabelHi = body.shortLabelHi || '';
  existing.tileImage = body.tileImage || {};
  existing.showOnHome = body.showOnHome;
  existing.homeOrder = body.homeOrder;
  existing.image = body.image || body.tileImage?.url || '';
  existing.color = body.color || '#EEF8F0';
  existing.icon = body.icon || 'ShoppingBasket';
  existing.sortOrder = body.sortOrder;
  existing.parent = parent;
  existing.isActive = body.isActive;
  await existing.save();

  const childCount = await Category.countDocuments({ parent: existing._id });
  return toAdminCategoryDTO(existing.toObject(), productCount, childCount);
}

export async function deleteAdminCategory(id) {
  const existing = await Category.findById(id).lean();
  if (!existing) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

  const [productCount, childCount] = await Promise.all([
    Product.countDocuments({ category: new mongoose.Types.ObjectId(id) }),
    Category.countDocuments({ parent: new mongoose.Types.ObjectId(id) }),
  ]);

  if (productCount > 0) {
    throw ApiError.coded(
      409,
      'CATEGORY_IN_USE',
      `Cannot delete "${existing.name}" while ${productCount} product(s) use it.`,
      { count: productCount },
    );
  }
  if (childCount > 0) {
    throw ApiError.coded(
      409,
      'CATEGORY_HAS_CHILDREN',
      `Cannot delete "${existing.name}" while ${childCount} sub-category(ies) belong to it.`,
      { count: childCount },
    );
  }

  await Category.deleteOne({ _id: existing._id });
  return { deletedId: String(existing._id) };
}
