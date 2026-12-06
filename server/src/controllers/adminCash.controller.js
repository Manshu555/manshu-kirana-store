import { z } from 'zod';
import { LIMITS } from '@mks/shared/limits';
import { ADJUSTMENT_DIRECTIONS } from '../models/DeliveryCashAdjustment.js';
import {
  confirmCashSettlement,
  createCashAdjustment,
  exportAdminCashCsv,
  getAdminCashOverview,
  getDriverCashLedger,
} from '../services/deliveryCash.service.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

export const cashOverviewQuerySchema = z
  .object({
    date: dateStr.optional(),
    from: dateStr.optional(),
    to: dateStr.optional(),
    driverId: objectId.optional(),
    status: z.enum(['all', 'settled', 'partial', 'pending']).optional().default('all'),
  })
  .strict();

export const driverLedgerQuerySchema = z
  .object({
    from: dateStr.optional(),
    to: dateStr.optional(),
  })
  .strict();

export const createSettlementBodySchema = z
  .object({
    driverId: objectId,
    amountPaise: z.number().int().min(1).max(LIMITS.ORDER_TOTAL_MAX * 50),
    settlementDate: dateStr.optional(),
    settlementReference: z.string().trim().max(80).optional().default(''),
    notes: z.string().trim().max(300).optional().default(''),
    idempotencyKey: z.string().trim().min(6).max(140).optional(),
  })
  .strict();

export const createAdjustmentBodySchema = z
  .object({
    driverId: objectId,
    adjustmentDate: dateStr.optional(),
    direction: z.enum(ADJUSTMENT_DIRECTIONS),
    amountPaise: z.number().int().min(1).max(LIMITS.ORDER_TOTAL_MAX * 10),
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(300),
    relatedCollectionId: objectId.nullable().optional(),
    relatedSettlementId: objectId.nullable().optional(),
    idempotencyKey: z.string().trim().min(6).max(140).optional(),
  })
  .strict();

export async function cashOverviewAdmin(req, res) {
  const data = await getAdminCashOverview(req.valid.query);
  res.json({ success: true, data });
}

export async function exportCashCsvAdmin(req, res) {
  const csv = await exportAdminCashCsv(req.valid.query);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="delivery-cash-collections.csv"');
  res.send(csv);
}

export async function driverCashLedgerAdmin(req, res) {
  const data = await getDriverCashLedger(req.valid.params.driverId, req.valid.query);
  res.json({ success: true, data });
}

export async function confirmSettlementAdmin(req, res) {
  const result = await confirmCashSettlement(req.valid.body, req.user);
  res.status(result.idempotentReplay ? 200 : 201).json({ success: true, data: result });
}

export async function createAdjustmentAdmin(req, res) {
  const result = await createCashAdjustment(req.valid.body, req.user);
  res.status(result.idempotentReplay ? 200 : 201).json({ success: true, data: result });
}
