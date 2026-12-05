import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { toProductCardDTO } from '../services/catalog.service.js';
import { resolveUserWholesalePermission } from '../services/wholesaleAccount.service.js';

const CARD_FIELDS = 'name nameHi slug brand category images variants ratingAvg ratingCount soldCount createdAt';
const SECTION_SIZE = 12;

export async function listCategories(_req, res) {
  const [categories, stats] = await Promise.all([
    Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    Product.aggregate([
      { $match: { isActive: true } },
      { $sort: { soldCount: -1, _id: 1 } },
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
          sampleImage: { $first: { $arrayElemAt: ['$images.url', 0] } },
        },
      },
    ]),
  ]);
  const statMap = new Map(stats.map((c) => [String(c._id), c]));
  res.json({
    success: true,
    data: categories.map((c) => {
      const st = statMap.get(String(c._id));
      const tileUrl = c.tileImage?.url || c.image || st?.sampleImage || '';
      return {
        id: String(c._id),
        name: c.name,
        nameHi: c.nameHi || '',
        slug: c.slug,
        description: c.description,
        descriptionHi: c.descriptionHi || '',
        shortLabel: c.shortLabel || '',
        shortLabelHi: c.shortLabelHi || '',
        image: c.image || tileUrl,
        tile: tileUrl ? { url: tileUrl, altEn: c.tileImage?.altEn || c.name, altHi: c.tileImage?.altHi || c.nameHi || '' } : null,
        showOnHome: c.showOnHome !== false,
        homeOrder: c.homeOrder || 0,
        color: c.color,
        icon: c.icon,
        productCount: st?.count || 0,
      };
    }),
  });
}

export async function homeSections(req, res) {
  const settings = await StoreSettings.get();
  const { allowWholesale } = await resolveUserWholesalePermission(req.user, settings);
  const threshold = settings.defaultLowStockThreshold;
  const looseLow = settings.defaultLooseLowStock;
  const active = { isActive: true };
  const populate = { path: 'category', select: 'name nameHi slug color' };

  const query = (filter, sort, limit = SECTION_SIZE) =>
    Product.find({ ...active, ...filter }).select(CARD_FIELDS).sort(sort).limit(limit).populate(populate).lean();

  const [bestSellers, popular, dailyEssentials, freshArrivals, recommended, offerIds] = await Promise.all([
    query({ isBestSeller: true }, { soldCount: -1 }),
    query({}, { soldCount: -1, _id: 1 }),
    query({ isDailyEssential: true }, { soldCount: -1 }),
    query({}, { createdAt: -1, _id: 1 }),
    query({ isFeatured: true }, { soldCount: -1 }),
    Product.aggregate([
      { $match: active },
      {
        $addFields: {
          maxDiscount: {
            $max: {
              $map: {
                input: '$variants',
                as: 'v',
                in: {
                  $cond: [
                    { $and: ['$$v.isActive', { $gt: ['$$v.mrp', 0] }, { $gt: ['$$v.stock', 0] }] },
                    { $divide: [{ $subtract: ['$$v.mrp', '$$v.price'] }, '$$v.mrp'] },
                    0,
                  ],
                },
              },
            },
          },
        },
      },
      { $match: { maxDiscount: { $gte: 0.1 } } },
      { $sort: { maxDiscount: -1, _id: 1 } },
      { $limit: SECTION_SIZE },
      { $project: { _id: 1 } },
    ]),
  ]);

  const offerDocs = await Product.find({ _id: { $in: offerIds.map((o) => o._id) } })
    .select(CARD_FIELDS)
    .populate(populate)
    .lean();
  const offerOrder = new Map(offerIds.map((o, i) => [String(o._id), i]));
  offerDocs.sort((a, b) => offerOrder.get(String(a._id)) - offerOrder.get(String(b._id)));

  const map = (list) => list.map((p) => toProductCardDTO(p, threshold, looseLow, { allowWholesale }));
  res.json({
    success: true,
    data: [
      { key: 'best-sellers', title: 'Best Sellers', subtitle: 'What the neighbourhood buys most', products: map(bestSellers) },
      { key: 'special-offers', title: 'Special Offers', subtitle: 'Biggest savings this week', products: map(offerDocs) },
      { key: 'daily-essentials', title: 'Daily Essentials', subtitle: 'Milk, bread, atta and more', products: map(dailyEssentials) },
      { key: 'popular', title: 'Popular Products', subtitle: 'Trusted brands, everyday prices', products: map(popular) },
      { key: 'fresh-arrivals', title: 'Fresh Arrivals', subtitle: 'Newly stocked on our shelves', products: map(freshArrivals) },
      { key: 'recommended', title: 'Recommended for You', subtitle: 'Hand-picked by the store', products: map(recommended) },
    ].filter((s) => s.products.length > 0),
  });
}
