import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { toAddressDTO } from './address.service.js';
import { Order, SYSTEM_CANCEL_REASONS } from '../models/Order.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function toSafeCustomerDTO(u, stats = null) {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    phone: u.phone || '',
    role: u.role || 'customer',
    isActive: u.isActive !== false,
    whatsappOptIn: {
      granted: Boolean(u.whatsappOptIn?.granted),
      at: u.whatsappOptIn?.at ? new Date(u.whatsappOptIn.at).toISOString() : null,
    },
    preferences: {
      language: u.preferences?.language || 'en',
      largeText: Boolean(u.preferences?.largeText),
      visualMode: Boolean(u.preferences?.visualMode),
    },
    orderCount: stats?.orderCount ?? 0,
    totalSpentPaise: stats?.totalSpentPaise ?? 0,
    lastOrderAt: stats?.lastOrderAt ? new Date(stats.lastOrderAt).toISOString() : null,
    createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null,
  };
}

export async function listAdminCustomers({ q = '', page = 1, limit = 20 }) {
  const filter = { role: { $in: ['customer', 'delivery'] } };
  if (q && q.trim()) {
    const re = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [{ name: re }, { email: re }, { phone: re }];
  }

  const skip = (page - 1) * limit;
  const [users, total] = await Promise.all([
    User.find(filter)
      .select('name email phone role isActive whatsappOptIn preferences createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  const userIds = users.map((u) => u._id);
  const orderStats = userIds.length
    ? await Order.aggregate([
        {
          $match: {
            user: { $in: userIds },
            status: { $ne: 'pending_payment' },
            'cancellation.reasonCode': { $nin: SYSTEM_CANCEL_REASONS },
          },
        },
        {
          $group: {
            _id: '$user',
            orderCount: { $sum: 1 },
            totalSpentPaise: {
              $sum: { $cond: [{ $ne: ['$status', 'Cancelled'] }, '$pricing.grandTotal', 0] },
            },
            lastOrderAt: { $max: '$createdAt' },
          },
        },
      ])
    : [];

  const statsMap = new Map(orderStats.map((s) => [String(s._id), s]));

  return {
    items: users.map((u) => toSafeCustomerDTO(u, statsMap.get(String(u._id)))),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getAdminCustomer(id) {
  const user = await User.findOne({ _id: new mongoose.Types.ObjectId(id), role: { $in: ['customer', 'delivery'] } })
    .select('name email phone role isActive whatsappOptIn preferences addresses createdAt')
    .lean();
  if (!user) throw ApiError.notFound('Customer not found', 'NOT_FOUND');

  const [orders, statsAgg] = await Promise.all([
    Order.find({ user: user._id })
      .select('orderId status deliveryMethod deliverySlot pricing payment createdAt')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Order.aggregate([
      {
        $match: {
          user: user._id,
          status: { $ne: 'pending_payment' },
          'cancellation.reasonCode': { $nin: SYSTEM_CANCEL_REASONS },
        },
      },
      {
        $group: {
          _id: null,
          orderCount: { $sum: 1 },
          totalSpentPaise: { $sum: { $cond: [{ $ne: ['$status', 'Cancelled'] }, '$pricing.grandTotal', 0] } },
          lastOrderAt: { $max: '$createdAt' },
        },
      },
    ]),
  ]);

  return {
    customer: toSafeCustomerDTO(user, statsAgg[0] || null),
    addresses: (user.addresses || []).map((a) => toAddressDTO(a)),
    recentOrders: orders.map((o) => ({
      id: String(o._id),
      orderId: o.orderId,
      status: o.status,
      deliveryMethod: o.deliveryMethod,
      deliverySlot: o.deliverySlot,
      grandTotal: o.pricing?.grandTotal || 0,
      paymentMethod: o.payment?.method,
      paymentStatus: o.payment?.status,
      createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : null,
    })),
  };
}

/** Generates a single-use 15-min password-reset URL for WhatsApp-assisted reset (§15.2). */
export async function generateAdminCustomerResetLink(id) {
  const user = await User.findOne({ _id: new mongoose.Types.ObjectId(id), role: { $in: ['customer', 'delivery'] } });
  if (!user) throw ApiError.notFound('Customer not found', 'NOT_FOUND');

  const rawToken = crypto.randomBytes(32).toString('hex');
  user.resetPasswordTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
  await user.save();

  const origin = env.clientOrigins[0] || 'http://localhost:5173';
  return {
    resetUrl: `${origin.replace(/\/$/, '')}/reset-password/${rawToken}`,
    expiresAt: user.resetPasswordExpires.toISOString(),
  };
}

/** Promotes or demotes a non-admin account between `customer` and `delivery` (delivery boy). */
export async function setAdminUserDeliveryRole(id, role) {
  if (!['customer', 'delivery'].includes(role)) {
    throw ApiError.badRequest('Role must be customer or delivery', undefined, 'VALIDATION_FAILED');
  }
  const user = await User.findById(new mongoose.Types.ObjectId(id));
  if (!user) throw ApiError.notFound('User not found', 'NOT_FOUND');
  if (user.role === 'admin') {
    throw ApiError.forbidden('Admin role cannot be changed here', 'FORBIDDEN');
  }
  if (user.role !== role) {
    user.role = role;
    user.refreshTokenVersion += 1;
    await user.save();
  }
  return toSafeCustomerDTO(user.toObject());
}

/** Creates a dedicated Delivery Boy account directly from Admin Customers. */
export async function createAdminDeliveryBoy({ name, email, phone, password }) {
  const lowerEmail = email.toLowerCase();
  const existingEmail = await User.findOne({ email: lowerEmail }).select('_id').lean();
  if (existingEmail) {
    throw ApiError.coded(409, 'EMAIL_TAKEN', 'An account with this email already exists');
  }
  if (phone) {
    const existingPhone = await User.findOne({ phone }).select('_id').lean();
    if (existingPhone) {
      throw ApiError.coded(409, 'PHONE_TAKEN', 'An account with this phone number already exists');
    }
  }
  const user = await User.create({
    name,
    email: lowerEmail,
    ...(phone ? { phone } : {}),
    password,
    role: 'delivery',
  });
  return toSafeCustomerDTO(user.toObject());
}
