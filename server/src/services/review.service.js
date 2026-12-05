import mongoose from 'mongoose';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { Review } from '../models/Review.js';
import { ApiError } from '../utils/ApiError.js';
import { cleanMultiline, cleanText } from '../utils/textSanitize.js';
import { withInventoryTransaction } from './inventory.service.js';

/**
 * Product reviews (ARCHITECTURE.md §4 Review, §6).
 * Rules: only a customer with a **Delivered** order containing the product may review it
 * (so every published review is a verified purchase); one review per customer per product.
 *
 * Eligibility comes from Phase 4's Order: status 'Delivered' with the product among its items.
 * `registerReviewEligibility()` can replace the resolver (tests use it); it must return null | { orderId }.
 */

export async function deliveredOrderResolver(userId, productId, { session } = {}) {
  const order = await Order.findOne(
    { user: userId, status: 'Delivered', 'items.product': productId },
    { _id: 1 },
  )
    .session(session || null)
    .lean();
  return order ? { orderId: String(order._id) } : null;
}

let eligibilityResolver = deliveredOrderResolver;

export function registerReviewEligibility(fn) {
  if (typeof fn !== 'function') throw new Error('Review eligibility resolver must be a function');
  eligibilityResolver = fn;
  return () => {
    if (eligibilityResolver === fn) eligibilityResolver = deliveredOrderResolver;
  };
}

const URL_RE = /(https?:\/\/|www\.)\S+/i;

/** "Asha Kumari" -> "Asha K." (no full names published). */
export function publicAuthorName(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Customer';
  if (parts.length === 1) return parts[0].slice(0, 30);
  return `${parts[0].slice(0, 30)} ${[...parts.at(-1)][0].toUpperCase()}.`;
}

export function toReviewDTO(r) {
  return {
    id: String(r._id),
    authorName: r.authorName,
    rating: r.rating,
    title: r.title,
    comment: r.comment,
    verifiedPurchase: r.verifiedPurchase,
    createdAt: r.createdAt,
  };
}

async function recomputeRating(productId, session) {
  const [agg] = await Review.aggregate([
    { $match: { product: productId, isPublished: true } },
    { $group: { _id: null, avg: { $avg: '$rating' }, n: { $sum: 1 } } },
  ]).session(session);
  await Product.updateOne(
    { _id: productId },
    { $set: { ratingAvg: agg ? Math.round(agg.avg * 100) / 100 : 0, ratingCount: agg ? agg.n : 0 } },
    { session },
  );
}

export async function createReview(user, productId, { rating, title = '', comment = '' }) {
  if (!mongoose.isValidObjectId(productId)) throw ApiError.badRequest('Invalid product id', undefined, 'INVALID_ID');
  const pid = new mongoose.Types.ObjectId(String(productId));
  const product = await Product.findOne({ _id: pid, isActive: true }).select('_id').lean();
  if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

  const cleanTitle = cleanText(title).trim();
  const cleanComment = cleanMultiline(comment).trim();
  if (URL_RE.test(cleanTitle) || URL_RE.test(cleanComment)) {
    throw ApiError.badRequest('Links are not allowed in reviews', undefined, 'REVIEW_LINKS_NOT_ALLOWED');
  }

  const existing = await Review.exists({ user: user._id, product: pid });
  if (existing) throw ApiError.conflict('You have already reviewed this product', undefined, 'REVIEW_EXISTS');

  try {
    return await withInventoryTransaction(async (session) => {
      const eligible = await eligibilityResolver(String(user._id), String(pid), { session });
      if (!eligible) {
        throw ApiError.forbidden('Only customers who received this product can review it', 'REVIEW_NOT_ELIGIBLE');
      }
      const [review] = await Review.create(
        [
          {
            product: pid,
            user: user._id,
            order: eligible.orderId && mongoose.isValidObjectId(eligible.orderId) ? eligible.orderId : null,
            authorName: publicAuthorName(user.name),
            rating,
            title: cleanTitle,
            comment: cleanComment,
            verifiedPurchase: true,
            isPublished: true,
          },
        ],
        { session },
      );
      await recomputeRating(pid, session);
      return toReviewDTO(review);
    });
  } catch (e) {
    // Two parallel submissions: the unique {user, product} index lets exactly one through.
    if (e?.code === 11000 || /E11000/.test(e?.message || '')) {
      throw ApiError.conflict('You have already reviewed this product', undefined, 'REVIEW_EXISTS');
    }
    throw e;
  }
}
