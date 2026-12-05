import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { toProductCardDTO } from '../services/catalog.service.js';
import { buildSearchFilter, escapeRegex, normalizeQuery } from '../services/search.service.js';
import { ApiError } from '../utils/ApiError.js';

const SORTS = {
  popular: { soldCount: -1, _id: 1 },
  newest: { createdAt: -1, _id: 1 },
  price_asc: { minPrice: 1, _id: 1 },
  price_desc: { minPrice: -1, _id: 1 },
  discount: { maxDiscount: -1, soldCount: -1, _id: 1 },
  name: { name: 1, _id: 1 },
};
export const SORT_KEYS = Object.keys(SORTS);

export async function listProducts(req, res) {
  const { category, q, brand, ids, minPrice, maxPrice, inStock, sort, page, limit } = req.valid.query;
  const match = { isActive: true };
  let categoryDoc = null;

  if (category) {
    categoryDoc = await Category.findOne({ slug: category, isActive: true }).lean();
    if (!categoryDoc) throw ApiError.notFound('Category not found');
    match.category = categoryDoc._id;
  }
  if (q) Object.assign(match, buildSearchFilter(q));
  if (brand?.length) match.brand = { $in: brand };
  if (ids?.length) match._id = { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) };

  const pipeline = [
    { $match: match },
    {
      $addFields: {
        activeVariants: { $filter: { input: '$variants', as: 'v', cond: '$$v.isActive' } },
      },
    },
    {
      $addFields: {
        minPrice: { $min: '$activeVariants.price' },
        totalStock: { $sum: '$activeVariants.stock' },
        maxDiscount: {
          $max: {
            $map: {
              input: '$activeVariants',
              as: 'v',
              in: {
                $cond: [{ $gt: ['$$v.mrp', 0] }, { $divide: [{ $subtract: ['$$v.mrp', '$$v.price'] }, '$$v.mrp'] }, 0],
              },
            },
          },
        },
      },
    },
  ];
  const post = {};
  if (minPrice != null || maxPrice != null) {
    post.minPrice = {};
    if (minPrice != null) post.minPrice.$gte = minPrice;
    if (maxPrice != null) post.minPrice.$lte = maxPrice;
  }
  if (inStock) post.totalStock = { $gt: 0 };
  if (Object.keys(post).length) pipeline.push({ $match: post });

  pipeline.push({
    $facet: {
      items: [
        { $sort: SORTS[sort] },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $lookup: { from: 'categories', localField: 'category', foreignField: '_id', as: 'category' } },
        { $set: { category: { $first: '$category' } } },
      ],
      total: [{ $count: 'n' }],
    },
  });

  const [settings, [result]] = await Promise.all([StoreSettings.get(), Product.aggregate(pipeline)]);
  const total = result.total[0]?.n || 0;
  res.json({
    success: true,
    data: {
      items: result.items.map((p) => toProductCardDTO(p, settings.defaultLowStockThreshold)),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      category: categoryDoc
        ? { id: String(categoryDoc._id), name: categoryDoc.name, slug: categoryDoc.slug, description: categoryDoc.description, color: categoryDoc.color, icon: categoryDoc.icon }
        : null,
    },
  });
}

export async function suggest(req, res) {
  const q = normalizeQuery(req.valid.query.q);
  if (!q) return res.json({ success: true, data: { products: [], categories: [] } });

  const [products, categories] = await Promise.all([
    Product.find({ isActive: true, ...buildSearchFilter(q) })
      .select('name slug brand images variants soldCount')
      .sort({ soldCount: -1 })
      .limit(8)
      .lean(),
    Category.find({ isActive: true, name: new RegExp(escapeRegex(q.split(' ')[0]), 'i') })
      .select('name slug icon color')
      .limit(3)
      .lean(),
  ]);

  res.json({
    success: true,
    data: {
      products: products.map((p) => {
        const active = p.variants.filter((v) => v.isActive);
        return {
          id: String(p._id),
          name: p.name,
          slug: p.slug,
          brand: p.brand,
          image: p.images?.[0]?.url || '',
          fromPrice: active.length ? Math.min(...active.map((v) => v.price)) : null,
        };
      }),
      categories: categories.map((c) => ({ id: String(c._id), name: c.name, slug: c.slug, icon: c.icon, color: c.color })),
    },
  });
}
