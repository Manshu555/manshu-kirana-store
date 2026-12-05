import multer from 'multer';
import { z } from 'zod';
import { ApiError } from '../utils/ApiError.js';
import {
  applyImportJob,
  exportImportErrorsCsv,
  exportInventoryMovementsCsv,
  exportOrdersFile,
  exportProductsFile,
  generateTemplateFile,
  getImportJob,
  previewImportFile,
} from '../services/importExport.service.js';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const sheetMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMPORT_BYTES, files: 1 },
});

export function singleSheetUpload(field = 'file') {
  const mw = sheetMulter.single(field);
  return (req, res, next) => {
    mw(req, res, (err) => {
      if (!err) {
        if (!req.file) return next(ApiError.coded(400, 'IMPORT_FILE_REQUIRED', 'Please choose an .xlsx or .csv file'));
        return next();
      }
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(ApiError.coded(413, 'PAYLOAD_TOO_LARGE', 'File must be 2 MB or smaller'));
      }
      return next(err);
    });
  };
}

export const templateParamsSchema = z.object({
  type: z.enum(['products', 'stock_price']),
  ext: z.enum(['xlsx', 'csv']),
});

export const applyImportBodySchema = z
  .object({
    mode: z.enum(['safe_update', 'create_update']).optional().default('safe_update'),
    stockMode: z.enum(['set', 'adjust']).optional().default('set'),
    onlyIfNoErrors: z.boolean().optional().default(false),
  })
  .strict();

export async function downloadTemplateAdmin(req, res) {
  const file = await generateTemplateFile(req.valid.params.type, req.valid.params.ext);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
}

export async function previewImportAdmin(req, res) {
  const type = String(req.body?.type || 'products');
  const job = await previewImportFile({ file: req.file, type }, req.user);
  res.status(201).json({ success: true, data: { job } });
}

export async function getImportJobAdmin(req, res) {
  const job = await getImportJob(req.valid.params.jobId);
  res.json({ success: true, data: { job } });
}

export async function applyImportAdmin(req, res) {
  const result = await applyImportJob(req.valid.params.jobId, req.valid.body, req.user);
  res.json({ success: true, data: result });
}

export async function downloadImportErrorsAdmin(req, res) {
  const file = await exportImportErrorsCsv(req.valid.params.jobId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
}

export async function exportProductsAdmin(req, res) {
  const file = await exportProductsFile(req.valid.params.ext);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
}

export async function exportOrdersAdmin(req, res) {
  const file = await exportOrdersFile(req.valid.params.ext, req.valid.query);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
}

export async function exportMovementsAdmin(_req, res) {
  const file = await exportInventoryMovementsCsv();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
}
