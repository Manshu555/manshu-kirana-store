import { LIMITS } from '@mks/shared/limits';
import { Coupon } from '../models/Coupon.js';
import { Order } from '../models/Order.js';
import { ApiError } from '../utils/ApiError.js';

export function toCouponDTO(c) {
  return {
    id: String(c._id),
    code: c.code,
    description: c.description || '',
    type: c.type,
    value: c.value,
    maxDiscount: c.maxDiscount ?? null,
    minOrderValue: c.minOrderValue ?? 0,
    validFrom: c.validFrom ? new Date(c.validFrom).toISOString() : null,
    validTo: c.validTo ? new Date(c.validTo).toISOString() : null,
    usageLimit: c.usageLimit ?? 0,
    usedCount: c.usedCount ?? 0,
    perUserLimit: c.perUserLimit ?? 1,
    isActive: c.isActive !== false,
    createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
    updatedAt: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
  };
}

function assertCouponRules(body) {
  if (body.type === 'percent' && (body.value < 1 || body.value > 100)) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', 'Percent coupon value must be between 1 and 100');
  }
  if (body.type === 'flat' && (body.value < 1 || body.value > LIMITS.PACK_PRICE_MAX)) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', 'Flat coupon discount exceeds allowed maximum');
  }
  if (new Date(body.validTo) <= new Date(body.validFrom)) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', 'Expiry date must be after start date');
  }
}

export async function listAdminCoupons() {
  const docs = await Coupon.find({}).sort({ createdAt: -1 }).lean();
  return docs.map(toCouponDTO);
}

export async function createAdminCoupon(body) {
  assertCouponRules(body);
  const code = body.code.trim().toUpperCase();
  const exists = await Coupon.findOne({ code }).select('_id').lean();
  if (exists) throw ApiError.coded(409, 'DUPLICATE', `Coupon code ${code} already exists`);

  const doc = await Coupon.create({
    code,
    description: body.description || '',
    type: body.type,
    value: body.value,
    maxDiscount: body.type === 'percent' ? body.maxDiscount ?? null : null,
    minOrderValue: body.minOrderValue ?? 0,
    validFrom: new Date(body.validFrom),
    validTo: new Date(body.validTo),
    usageLimit: body.usageLimit ?? 0,
    perUserLimit: body.perUserLimit ?? 1,
    isActive: body.isActive !== false,
  });
  return toCouponDTO(doc.toObject());
}

export async function updateAdminCoupon(id, body) {
  assertCouponRules(body);
  const doc = await Coupon.findById(id);
  if (!doc) throw ApiError.notFound('Coupon not found', 'COUPON_NOT_FOUND');

  const code = body.code.trim().toUpperCase();
  if (code !== doc.code) {
    const conflict = await Coupon.findOne({ code, _id: { $ne: doc._id } }).select('_id').lean();
    if (conflict) throw ApiError.coded(409, 'DUPLICATE', `Coupon code ${code} already exists`);
  }

  doc.code = code;
  doc.description = body.description || '';
  doc.type = body.type;
  doc.value = body.value;
  doc.maxDiscount = body.type === 'percent' ? body.maxDiscount ?? null : null;
  doc.minOrderValue = body.minOrderValue ?? 0;
  doc.validFrom = new Date(body.validFrom);
  doc.validTo = new Date(body.validTo);
  doc.usageLimit = body.usageLimit ?? 0;
  doc.perUserLimit = body.perUserLimit ?? 1;
  doc.isActive = body.isActive !== false;
  await doc.save();
  return toCouponDTO(doc.toObject());
}

export async function deleteAdminCoupon(id) {
  const res = await Coupon.deleteOne({ _id: id });
  if (res.deletedCount === 0) throw ApiError.notFound('Coupon not found', 'COUPON_NOT_FOUND');
  return { deletedId: String(id) };
}

/**
 * Pure server-side coupon validation & BigInt discount calculation (§5.7, §6.8).
 * Does not mutate `usedCount`; checkout can invoke this inside an order transaction when wired.
 */
export async function validateCouponForOrder({ code, itemsTotalPaise, userId = null, now = new Date() }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw ApiError.coded(400, 'COUPON_INVALID', 'Enter a coupon code');

  const coupon = await Coupon.findOne({ code: cleanCode }).lean();
  if (!coupon || !coupon.isActive) {
    throw ApiError.coded(404, 'COUPON_INVALID', 'This coupon code is invalid or inactive');
  }
  if (now < new Date(coupon.validFrom) || now > new Date(coupon.validTo)) {
    throw ApiError.coded(400, 'COUPON_EXPIRED', 'This coupon is not active for the current date');
  }
  if (itemsTotalPaise < (coupon.minOrderValue || 0)) {
    throw ApiError.coded(400, 'COUPON_MIN_ORDER', 'Order total is below the minimum required for this coupon', {
      minOrderValue: coupon.minOrderValue,
    });
  }
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    throw ApiError.coded(409, 'COUPON_USAGE_EXCEEDED', 'This coupon has reached its maximum redemptions');
  }
  if (userId && coupon.perUserLimit > 0) {
    const usedByUser = await Order.countDocuments({
      user: userId,
      'coupon.code': coupon.code,
      status: { $ne: 'Cancelled' },
    });
    if (usedByUser >= coupon.perUserLimit) {
      throw ApiError.coded(409, 'COUPON_USER_LIMIT', 'You have already used this coupon the maximum number of times');
    }
  }

  let discountPaise = 0;
  if (coupon.type === 'percent') {
    const raw = Number((BigInt(itemsTotalPaise) * BigInt(coupon.value) + 50n) / 100n);
    discountPaise = coupon.maxDiscount ? Math.min(raw, coupon.maxDiscount) : raw;
  } else {
    discountPaise = Math.min(coupon.value, itemsTotalPaise);
  }
  discountPaise = Math.max(0, Math.min(discountPaise, itemsTotalPaise));

  return {
    coupon: toCouponDTO(coupon),
    discountPaise,
  };
}
