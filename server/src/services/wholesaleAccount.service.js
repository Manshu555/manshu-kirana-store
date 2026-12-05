import mongoose from 'mongoose';
import { StoreSettings } from '../models/StoreSettings.js';
import { User } from '../models/User.js';
import { WHOLESALE_STATUSES, WholesaleAccount } from '../models/WholesaleAccount.js';
import { ApiError } from '../utils/ApiError.js';

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function toWholesaleAccountDTO(doc, { includeAudit = false } = {}) {
  if (!doc) return null;
  const userObj = doc.user && typeof doc.user === 'object' && doc.user.email ? doc.user : null;
  const dto = {
    id: String(doc._id),
    userId: userObj ? String(userObj._id) : String(doc.user),
    user: userObj
      ? {
          id: String(userObj._id),
          name: userObj.name || '',
          email: userObj.email || '',
          phone: userObj.phone || '',
          customerType: userObj.customerType || 'retail',
        }
      : undefined,
    businessName: doc.businessName,
    contactPerson: doc.contactPerson,
    phone: doc.phone,
    businessAddress: doc.businessAddress,
    pincode: doc.pincode,
    gstin: doc.gstin || '',
    businessType: doc.businessType || 'kirana',
    status: doc.status,
    adminNote: doc.adminNote || '',
    reviewedAt: doc.reviewedAt ? new Date(doc.reviewedAt).toISOString() : null,
    paymentTerms: {
      allowPostpaid: Boolean(doc.paymentTerms?.allowPostpaid),
      creditLimit: doc.paymentTerms?.creditLimit || 0,
      outstandingBalance: doc.paymentTerms?.outstandingBalance || 0,
      dueDays: doc.paymentTerms?.dueDays || 0,
    },
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
  if (includeAudit) {
    dto.auditHistory = (doc.auditHistory || []).map((a) => ({
      action: a.action,
      status: a.status || null,
      note: a.note || '',
      amountDelta: a.amountDelta || 0,
      actorType: a.actorType,
      at: a.at ? new Date(a.at).toISOString() : null,
    }));
  }
  return dto;
}

/**
 * Resolves wholesale pricing & ordering permission strictly from server DB state (never client headers/params).
 */
export async function resolveUserWholesalePermission(user, settings = null) {
  const cfg = settings || (await StoreSettings.get());
  const requireApproval = cfg.requireWholesaleApproval !== false;
  if (!user) {
    return { allowWholesale: false, requireWholesaleApproval: requireApproval, customerType: 'retail', account: null };
  }

  const account = await WholesaleAccount.findOne({ user: user._id }).lean();
  const status = account?.status || null;
  const customerType = user.customerType || 'retail';

  let allowWholesale = false;
  if (user.role === 'admin') {
    allowWholesale = true;
  } else if (requireApproval) {
    allowWholesale = customerType === 'wholesale' && status === 'approved';
  } else {
    allowWholesale = status !== 'suspended' && status !== 'rejected';
  }

  return {
    allowWholesale,
    requireWholesaleApproval: requireApproval,
    customerType,
    account: toWholesaleAccountDTO(account),
  };
}

export async function getMyWholesaleAccount(user) {
  return resolveUserWholesalePermission(user);
}

export async function applyWholesaleAccount(user, payload) {
  const existing = await WholesaleAccount.findOne({ user: user._id });
  if (existing) {
    if (existing.status === 'approved') {
      throw ApiError.coded(409, 'ALREADY_WHOLESALE_APPROVED', 'Your wholesale account is already approved');
    }
    if (existing.status === 'suspended') {
      throw ApiError.coded(403, 'WHOLESALE_SUSPENDED', 'Your wholesale account is suspended. Contact the store.');
    }
    const wasRejected = existing.status === 'rejected';
    existing.businessName = payload.businessName;
    existing.contactPerson = payload.contactPerson;
    existing.phone = payload.phone;
    existing.businessAddress = payload.businessAddress;
    existing.pincode = payload.pincode;
    existing.gstin = payload.gstin || '';
    existing.businessType = payload.businessType || 'kirana';
    existing.status = 'pending';
    existing.auditHistory.push({
      action: wasRejected ? 'reapplied' : 'updated_application',
      status: 'pending',
      note: 'Customer submitted wholesale application',
      by: user._id,
      actorType: 'customer',
      at: new Date(),
    });
    await existing.save();
    return resolveUserWholesalePermission(user);
  }

  await WholesaleAccount.create({
    user: user._id,
    businessName: payload.businessName,
    contactPerson: payload.contactPerson,
    phone: payload.phone,
    businessAddress: payload.businessAddress,
    pincode: payload.pincode,
    gstin: payload.gstin || '',
    businessType: payload.businessType || 'kirana',
    status: 'pending',
    paymentTerms: { allowPostpaid: false, creditLimit: 0, outstandingBalance: 0, dueDays: 0 },
    auditHistory: [
      {
        action: 'applied',
        status: 'pending',
        note: 'Initial wholesale account request',
        by: user._id,
        actorType: 'customer',
        at: new Date(),
      },
    ],
  });

  return resolveUserWholesalePermission(user);
}

export async function listAdminWholesaleAccounts({ status, q = '', page = 1, limit = 20 } = {}) {
  const clauses = [];
  if (status && WHOLESALE_STATUSES.includes(status)) {
    clauses.push({ status });
  }
  if (q && q.trim()) {
    const re = new RegExp(escapeRegex(q.trim()), 'i');
    const matchedUsers = await User.find({ $or: [{ name: re }, { email: re }, { phone: re }] })
      .select('_id')
      .limit(50)
      .lean();
    const userIds = matchedUsers.map((u) => u._id);
    clauses.push({
      $or: [
        { businessName: re },
        { contactPerson: re },
        { phone: re },
        { pincode: re },
        { gstin: re },
        ...(userIds.length ? [{ user: { $in: userIds } }] : []),
      ],
    });
  }

  const filter = clauses.length ? { $and: clauses } : {};
  const skip = (page - 1) * limit;

  const [docs, total] = await Promise.all([
    WholesaleAccount.find(filter)
      .populate('user', 'name email phone customerType')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    WholesaleAccount.countDocuments(filter),
  ]);

  return {
    items: docs.map((d) => toWholesaleAccountDTO(d, { includeAudit: false })),
    page,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function getAdminWholesaleAccount(id) {
  const doc = await WholesaleAccount.findById(id).populate('user', 'name email phone customerType').lean();
  if (!doc) throw ApiError.notFound('Wholesale account not found', 'WHOLESALE_ACCOUNT_NOT_FOUND');
  return toWholesaleAccountDTO(doc, { includeAudit: true });
}

export async function reviewWholesaleAccountStatus(id, { status, adminNote = '' }, adminUser) {
  if (!['approved', 'rejected', 'suspended'].includes(status)) {
    throw ApiError.badRequest('Invalid wholesale review status', undefined, 'VALIDATION_FAILED');
  }
  if ((status === 'rejected' || status === 'suspended') && !String(adminNote || '').trim()) {
    throw ApiError.badRequest('Please provide a note explaining the decision', undefined, 'VALIDATION_FAILED');
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const account = await WholesaleAccount.findById(id).session(session);
      if (!account) throw ApiError.notFound('Wholesale account not found', 'WHOLESALE_ACCOUNT_NOT_FOUND');

      const now = new Date();
      account.status = status;
      account.adminNote = String(adminNote || '').trim();
      account.reviewedBy = adminUser._id;
      account.reviewedAt = now;
      account.auditHistory.push({
        action: `status_${status}`,
        status,
        note: account.adminNote || `Marked ${status} by admin`,
        by: adminUser._id,
        actorType: 'admin',
        at: now,
      });
      await account.save({ session });

      await User.updateOne(
        { _id: account.user },
        { $set: { customerType: status === 'approved' ? 'wholesale' : 'retail' } },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }

  return getAdminWholesaleAccount(id);
}
