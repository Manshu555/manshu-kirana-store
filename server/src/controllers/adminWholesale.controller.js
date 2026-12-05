import { z } from 'zod';
import { LIMITS } from '@mks/shared/limits';
import { CRATE_ACTIONS } from '../models/CrateLedger.js';
import { getAdminWholesaleOverview, getAdminWholesaleReports } from '../services/adminWholesale.service.js';
import {
  listCrateLedger,
  listCustomerCrateBalances,
  recordCrateMovement,
} from '../services/crateLedger.service.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const wholesaleRangeQuerySchema = z.object({
  range: z.enum(['today', '7d', '30d', 'all']).optional().default('30d'),
});

export const crateMovementBodySchema = z
  .object({
    customerId: objectId,
    orderId: z.string().trim().max(60).nullable().optional(),
    variantId: objectId.nullable().optional(),
    action: z.enum(CRATE_ACTIONS),
    qty: z.number().int().finite().min(-LIMITS.WHOLESALE_PACKS_PER_LINE_MAX).max(LIMITS.WHOLESALE_PACKS_PER_LINE_MAX),
    depositCharged: z.number().int().min(0).max(LIMITS.ORDER_TOTAL_MAX).optional(),
    refundOrCreditAdjustment: z.number().int().min(0).max(LIMITS.ORDER_TOTAL_MAX).optional().default(0),
    adjustmentType: z.enum(['none', 'refund', 'credit', 'charge']).optional().default('none'),
    note: z.string().trim().max(400).optional().default(''),
    idempotencyKey: z.string().trim().min(6).max(120).regex(/^[A-Za-z0-9._:-]+$/).optional(),
  })
  .strict();

export const crateLedgerQuerySchema = z.object({
  customerId: objectId.optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export async function wholesaleOverviewAdmin(req, res) {
  const data = await getAdminWholesaleOverview(req.valid.query);
  res.json({ success: true, data });
}

export async function wholesaleReportsAdmin(req, res) {
  const data = await getAdminWholesaleReports(req.valid.query);
  res.json({ success: true, data });
}

export async function crateBalancesAdmin(_req, res) {
  const data = await listCustomerCrateBalances();
  res.json({ success: true, data });
}

export async function crateLedgerAdmin(req, res) {
  const data = await listCrateLedger(req.valid.query);
  res.json({ success: true, data });
}

export async function recordCrateMovementAdmin(req, res) {
  const entry = await recordCrateMovement(req.valid.body, req.user);
  res.status(201).json({ success: true, data: { entry } });
}
