import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { parse as parseCsv } from 'csv-parse/sync';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import { LIMITS } from '@mks/shared/limits';
import { validateLooseConfig } from '@mks/shared/looseRules';
import { parseRupees } from '@mks/shared/pricing';
import { formatQuantity, parseQuantity } from '@mks/shared/quantity';
import { baseUnitOf } from '@mks/shared/units';
import { Category } from '../models/Category.js';
import { ImportJob } from '../models/ImportJob.js';
import { InventoryMovement } from '../models/InventoryMovement.js';
import { Order } from '../models/Order.js';
import { Product, UNITS } from '../models/Product.js';
import { change, publishInventoryEvents, withInventoryTransaction } from './inventory.service.js';
import { stockUnitOf } from './lowStock.service.js';
import { ApiError } from '../utils/ApiError.js';
import { csvSafeCell, withUtf8Bom } from '../utils/csvSafe.js';
import { slugify } from '../utils/slugify.js';
import { cleanMultiline, cleanText } from '../utils/textSanitize.js';

export const PRODUCT_COLUMNS = [
  'sku',
  'product_name',
  'brand',
  'category_slug',
  'product_type',
  'variant_label',
  'unit_value',
  'unit',
  'mrp',
  'price',
  'price_per_unit',
  'price_unit',
  'mrp_per_unit',
  'min_qty',
  'step_qty',
  'max_qty',
  'quick_qtys',
  'allow_custom_qty',
  'stock',
  'low_stock_threshold',
  'is_active',
  'name_hi',
  'description',
  'description_hi',
  'tags',
  'keywords_hi',
  'image_url',
  'image_alt_hi',
  'product_group',
];

export const STOCK_PRICE_COLUMNS = [
  'sku',
  'mrp',
  'price',
  'price_per_unit',
  'price_unit',
  'mrp_per_unit',
  'stock',
  'stock_adjustment',
  'is_active',
];

function paiseToRupeeCell(paise) {
  const n = Number(paise);
  if (!Number.isSafeInteger(n) || n < 0) return '';
  const whole = Math.floor(n / 100);
  const rem = n % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, '0')}`;
}

function parseBoolCell(raw, defaultVal = true) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return defaultVal;
  if (['true', 'yes', '1', 'y', 'हाँ'].includes(s)) return true;
  if (['false', 'no', '0', 'n', 'नहीं'].includes(s)) return false;
  return null;
}

function parseSignedQty(raw, expectedBaseUnit) {
  const s = String(raw ?? '').trim();
  if (!s) return { empty: true };
  if (/,/.test(s)) return { error: `Invalid quantity "${s}" (use "." for decimals, not ",")` };
  const neg = s.startsWith('-');
  const pos = s.startsWith('+');
  const body = neg || pos ? s.slice(1).trim() : s;
  try {
    const parsed = parseQuantity(body);
    if (expectedBaseUnit && parsed.baseUnit !== expectedBaseUnit) {
      return { error: `Wrong unit in "${s}" — expected ${expectedBaseUnit}` };
    }
    return { base: neg ? -parsed.base : parsed.base, baseUnit: parsed.baseUnit, parsed };
  } catch {
    return { error: `Unknown quantity "${s}"` };
  }
}

function parsePackStockInt(raw, allowNegative = false) {
  const s = String(raw ?? '').trim();
  if (!s) return { empty: true };
  if (!/^[+-]?\d+$/.test(s)) return { error: `Pack stock must be a whole number, got "${s}"` };
  const n = Number(s);
  if (!Number.isSafeInteger(n) || (!allowNegative && n < 0) || Math.abs(n) > LIMITS.STOCK_MAX) {
    return { error: `Pack stock "${s}" is out of range` };
  }
  return { value: n };
}

function formatDiff(parts) {
  return parts.filter(Boolean).join(', ');
}

export async function generateTemplateFile(type, ext) {
  if (!['products', 'stock_price'].includes(type)) throw ApiError.badRequest('Invalid template type');
  if (!['xlsx', 'csv'].includes(ext)) throw ApiError.badRequest('Invalid file format');

  const cols = type === 'products' ? PRODUCT_COLUMNS : STOCK_PRICE_COLUMNS;
  const samplePackaged =
    type === 'products'
      ? {
          sku: 'EX-SALT-1KG',
          product_name: 'Example Iodised Salt',
          brand: 'ExampleBrand',
          category_slug: 'staples',
          product_type: 'packaged',
          variant_label: '1 kg',
          unit_value: '1',
          unit: 'kg',
          mrp: '28',
          price: '25',
          stock: '40',
          low_stock_threshold: '5',
          is_active: 'yes',
          name_hi: 'उदाहरण नमक',
          description: 'Clean iodised salt pack',
          description_hi: 'साफ़ आयोडीन युक्त नमक',
          tags: 'salt,namak',
          keywords_hi: 'नमक',
          product_group: 'example-salt',
        }
      : { sku: 'EX-SALT-1KG', mrp: '28', price: '26', stock: '50', is_active: 'yes' };

  const sampleLoose =
    type === 'products'
      ? {
          sku: 'EX-TOOR-LOOSE',
          product_name: 'Example Toor Dal',
          brand: '',
          category_slug: 'staples',
          product_type: 'loose',
          price_per_unit: '120',
          price_unit: '1 kg',
          mrp_per_unit: '140',
          min_qty: '250 g',
          step_qty: '50 g',
          max_qty: '10 kg',
          quick_qtys: '250 g, 500 g, 1 kg, 2 kg',
          allow_custom_qty: 'yes',
          stock: '42.5 kg',
          low_stock_threshold: '2 kg',
          is_active: 'yes',
          name_hi: 'तूर दाल',
          description: 'Unpolished toor dal',
          description_hi: 'बिना पॉलिश की तूर दाल',
          keywords_hi: 'अरहर, तुअर',
          product_group: 'example-toor-dal',
        }
      : { sku: 'EX-TOOR-LOOSE', price_per_unit: '125', price_unit: '1 kg', stock_adjustment: '+5 kg', is_active: 'yes' };

  const rows = [samplePackaged, sampleLoose].map((r) => cols.map((c) => csvSafeCell(r[c] ?? '')));

  if (ext === 'csv') {
    const csv = stringifyCsv([cols, ...rows]);
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: `${type}-template.csv`,
      buffer: Buffer.from(withUtf8Bom(csv), 'utf8'),
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(type === 'products' ? 'Products' : 'Stock & Prices');
  ws.addRow(cols);
  ws.getRow(1).font = { bold: true };
  rows.forEach((r) => ws.addRow(r));

  if (type === 'products') {
    const categories = await Category.find({ isActive: true }).select('slug').sort({ sortOrder: 1 }).lean();
    const catList = categories.map((c) => c.slug).join(',');
    const typeIdx = cols.indexOf('product_type') + 1;
    const unitIdx = cols.indexOf('unit') + 1;
    const catIdx = cols.indexOf('category_slug') + 1;
    for (let r = 2; r <= 200; r += 1) {
      ws.getCell(r, typeIdx).dataValidation = { type: 'list', allowBlank: true, formulae: ['"packaged,loose"'] };
      ws.getCell(r, unitIdx).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${UNITS.join(',')}"`],
      };
      if (catList && catList.length < 240) {
        ws.getCell(r, catIdx).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${catList}"`] };
      }
    }
  }

  const inst = wb.addWorksheet('Instructions');
  inst.addRow(['Manshu Kirana Store — Import Instructions / इम्पोर्ट निर्देश']);
  inst.addRow(['1. Prices are in rupees (e.g. 52.50). Do not include ₹ symbol. / दाम रुपये में लिखें (जैसे 52.50)।']);
  inst.addRow(['2. Packaged rows: fill variant_label, unit_value, unit, mrp, price; leave loose columns empty.']);
  inst.addRow(['3. Loose rows: set product_type=loose, fill price_per_unit, price_unit (e.g. 1 kg), min_qty, step_qty, max_qty, quick_qtys, stock with unit (e.g. 42.5 kg).']);
  inst.addRow(['4. Save CSV files as CSV UTF-8 so Hindi text stays intact.']);

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `${type}-template.xlsx`,
    buffer: buf,
  };
}

function detectFileKind(file) {
  const name = String(file.originalname || '').toLowerCase();
  const buf = file.buffer;
  if (name.endsWith('.xlsx') || (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) {
    return 'xlsx';
  }
  if (name.endsWith('.csv')) return 'csv';
  throw ApiError.coded(400, 'INVALID_IMPORT_FILE', 'Only .xlsx or .csv UTF-8 files are supported');
}

async function readRowsFromUpload(file) {
  const kind = detectFileKind(file);
  if (kind === 'csv') {
    const text = file.buffer.toString('utf8');
    if (text.includes('\uFFFD')) {
      throw ApiError.coded(400, 'CSV_ENCODING_ERROR', 'Save as CSV UTF-8 so Hindi and symbols read cleanly.');
    }
    const records = parseCsv(text.replace(/^\uFEFF/, ''), {
      columns: (headers) => headers.map((h) => String(h).trim().toLowerCase()),
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    });
    return records;
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file.buffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const headers = [];
  const rows = [];
  ws.eachRow((row, rowNum) => {
    const vals = row.values.slice(1).map((v) => {
      if (v && typeof v === 'object' && v.text) return String(v.text).trim();
      return v == null ? '' : String(v).trim();
    });
    if (rowNum === 1) {
      vals.forEach((h) => headers.push(h.toLowerCase()));
    } else if (vals.some(Boolean)) {
      const obj = {};
      headers.forEach((h, i) => {
        if (h) obj[h] = vals[i] ?? '';
      });
      rows.push(obj);
    }
  });
  return rows;
}

export async function previewImportFile({ file, type }, adminUser) {
  if (!['products', 'stock_price'].includes(type)) throw ApiError.badRequest('Invalid import type');
  if (!file?.buffer?.length) throw ApiError.badRequest('Please upload a file');

  const fileHash = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const rawRows = await readRowsFromUpload(file);
  if (rawRows.length === 0) throw ApiError.coded(400, 'IMPORT_EMPTY', 'The uploaded file has no data rows');
  if (rawRows.length > 5000) throw ApiError.coded(400, 'IMPORT_TOO_MANY_ROWS', 'Maximum 5,000 rows per import');

  const recentSameHash = await ImportJob.findOne({
    fileHash,
    createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
  })
    .select('_id createdAt')
    .lean();
  const warnings = recentSameHash ? ['Identical file was already uploaded in the last 24 hours.'] : [];

  const [categories, existingProducts] = await Promise.all([
    Category.find({}).lean(),
    Product.find({}).lean(),
  ]);
  const catBySlug = new Map(categories.map((c) => [c.slug.toLowerCase(), c]));
  const bySku = new Map();
  for (const p of existingProducts) {
    for (const v of p.variants || []) {
      bySku.set(v.sku.toUpperCase(), { product: p, variant: v });
    }
  }

  // Duplicate SKU detection within the uploaded file (§9 #4)
  const skuCounts = new Map();
  for (const r of rawRows) {
    const sku = String(r.sku || '').trim().toUpperCase();
    if (sku) skuCounts.set(sku, (skuCounts.get(sku) || 0) + 1);
  }

  const parsedRows = [];
  const summary = { total: rawRows.length, create: 0, update: 0, unchanged: 0, errors: 0, warnings: warnings.length };

  for (const [idx, raw] of rawRows.entries()) {
    const rowNumber = idx + 2;
    const errors = [];
    const sku = String(raw.sku || '').trim().toUpperCase();
    if (!sku) errors.push(`Row ${rowNumber}: SKU is required`);
    else if (skuCounts.get(sku) > 1) errors.push(`Row ${rowNumber}: Duplicate SKU "${sku}" inside the uploaded file`);

    const existing = sku ? bySku.get(sku) : null;

    if (type === 'stock_price') {
      if (!existing && errors.length === 0) {
        errors.push(`Row ${rowNumber}: SKU "${sku}" does not exist in catalogue`);
      }
      if (errors.length === 0 && existing) {
        const v = existing.variant;
        const kind = v.kind || 'packaged';
        const diffParts = [];
        const normalized = { sku, variantId: String(v._id), kind };

        if (kind === 'loose') {
          if (raw.price || raw.mrp) {
            errors.push(`Row ${rowNumber}: Loose SKU "${sku}" must use price_per_unit, not price/mrp`);
          }
          if (raw.price_per_unit) {
            const pPaise = parseRupees(raw.price_per_unit);
            const per = parseSignedQty(raw.price_unit || `1 ${v.loose.displayUnit}`, v.loose.baseUnit);
            if (!pPaise || pPaise < 1) errors.push(`Row ${rowNumber}: Invalid price_per_unit "${raw.price_per_unit}"`);
            if (per.error || !per.base || per.base < 1) errors.push(`Row ${rowNumber}: ${per.error || 'Invalid price_unit'}`);
            if (pPaise && per.base) {
              normalized.rate = { pricePaise: pPaise, perQty: per.base };
              diffParts.push(`rate ₹${paiseToRupeeCell(v.loose.rate.pricePaise)} → ₹${paiseToRupeeCell(pPaise)}`);
            }
          }
          if (raw.mrp_per_unit) {
            const mPaise = parseRupees(raw.mrp_per_unit);
            const per = parseSignedQty(raw.price_unit || `1 ${v.loose.displayUnit}`, v.loose.baseUnit);
            if (!mPaise || mPaise < 1) errors.push(`Row ${rowNumber}: Invalid mrp_per_unit`);
            else if (per.base) normalized.mrpRate = { pricePaise: mPaise, perQty: per.base };
          }
          if (raw.stock && raw.stock_adjustment) {
            errors.push(`Row ${rowNumber}: Provide either stock or stock_adjustment, not both`);
          } else if (raw.stock) {
            const q = parseSignedQty(raw.stock, v.loose.baseUnit);
            if (q.error || q.base < 0) errors.push(`Row ${rowNumber}: ${q.error || 'Negative stock'}`);
            else {
              normalized.stockSetTo = q.base;
              diffParts.push(`stock ${formatQuantity(v.stock, v.loose.baseUnit)} → ${formatQuantity(q.base, v.loose.baseUnit)}`);
            }
          } else if (raw.stock_adjustment) {
            const q = parseSignedQty(raw.stock_adjustment, v.loose.baseUnit);
            if (q.error || q.base === 0) errors.push(`Row ${rowNumber}: ${q.error || 'Adjustment cannot be 0'}`);
            else {
              normalized.stockDelta = q.base;
              diffParts.push(`stock ${q.base >= 0 ? '+' : '-'}${formatQuantity(Math.abs(q.base), v.loose.baseUnit)}`);
            }
          }
        } else {
          if (raw.price_per_unit || raw.price_unit || raw.mrp_per_unit) {
            errors.push(`Row ${rowNumber}: Packaged SKU "${sku}" must use price/mrp, not price_per_unit`);
          }
          const nextPrice = raw.price ? parseRupees(raw.price) : v.price;
          const nextMrp = raw.mrp ? parseRupees(raw.mrp) : v.mrp;
          if (raw.price && nextPrice === null) errors.push(`Row ${rowNumber}: Invalid price "${raw.price}"`);
          if (raw.mrp && nextMrp === null) errors.push(`Row ${rowNumber}: Invalid mrp "${raw.mrp}"`);
          if (nextPrice !== null && nextMrp !== null && nextPrice > nextMrp) {
            errors.push(`Row ${rowNumber}: price cannot exceed mrp`);
          }
          if (raw.price && nextPrice !== v.price) {
            normalized.price = nextPrice;
            diffParts.push(`price ₹${paiseToRupeeCell(v.price)} → ₹${paiseToRupeeCell(nextPrice)}`);
          }
          if (raw.mrp && nextMrp !== v.mrp) normalized.mrp = nextMrp;

          if (raw.stock && raw.stock_adjustment) {
            errors.push(`Row ${rowNumber}: Provide either stock or stock_adjustment, not both`);
          } else if (raw.stock) {
            const s = parsePackStockInt(raw.stock, false);
            if (s.error) errors.push(`Row ${rowNumber}: ${s.error}`);
            else {
              normalized.stockSetTo = s.value;
              diffParts.push(`stock ${v.stock} → ${s.value}`);
            }
          } else if (raw.stock_adjustment) {
            const s = parsePackStockInt(raw.stock_adjustment, true);
            if (s.error || s.value === 0) errors.push(`Row ${rowNumber}: ${s.error || 'Adjustment cannot be 0'}`);
            else {
              normalized.stockDelta = s.value;
              diffParts.push(`stock ${s.value > 0 ? `+${s.value}` : s.value}`);
            }
          }
        }

        if (raw.is_active !== undefined && raw.is_active !== '') {
          const b = parseBoolCell(raw.is_active);
          if (b === null) errors.push(`Row ${rowNumber}: Invalid is_active "${raw.is_active}"`);
          else if (b !== v.isActive) {
            normalized.isActive = b;
            diffParts.push(`active ${v.isActive} → ${b}`);
          }
        }

        const action = errors.length ? 'error' : diffParts.length ? 'update' : 'unchanged';
        summary[action === 'error' ? 'errors' : action] += 1;
        parsedRows.push({ rowNumber, sku, action, diff: formatDiff(diffParts), rowErrors: errors, raw, normalized: errors.length ? null : normalized });
        continue;
      }
    }

    // Full products import
    if (type === 'products' && errors.length === 0) {
      const pType = String(raw.product_type || 'packaged').trim().toLowerCase() || 'packaged';
      if (!['packaged', 'loose'].includes(pType)) {
        errors.push(`Row ${rowNumber}: product_type must be packaged or loose`);
      }
      if (existing && (existing.variant.kind || 'packaged') !== pType) {
        errors.push(`Row ${rowNumber}: Cannot change existing SKU "${sku}" product_type via import`);
      }
      const prodName = cleanText(raw.product_name || '');
      if (!prodName) errors.push(`Row ${rowNumber}: product_name is required`);

      const catSlug = String(raw.category_slug || '').trim().toLowerCase();
      const cat = catBySlug.get(catSlug);
      if (!cat) errors.push(`Row ${rowNumber}: Unknown category_slug "${raw.category_slug}"`);

      const isActive = parseBoolCell(raw.is_active, true);
      if (isActive === null) errors.push(`Row ${rowNumber}: Invalid is_active "${raw.is_active}"`);

      const groupSlug = slugify(raw.product_group || prodName) || slugify(sku);
      if (existing && raw.product_group && existing.product.slug !== groupSlug) {
        errors.push(`Row ${rowNumber}: SKU "${sku}" belongs to product "${existing.product.slug}", not "${groupSlug}"`);
      }

      const normalized = {
        sku,
        productName: prodName,
        nameHi: cleanText(raw.name_hi || ''),
        brand: cleanText(raw.brand || ''),
        categoryId: cat ? String(cat._id) : '',
        productGroup: groupSlug,
        productType: pType,
        description: cleanMultiline(raw.description || ''),
        descriptionHi: cleanMultiline(raw.description_hi || ''),
        tags: String(raw.tags || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
        keywordsHi: String(raw.keywords_hi || '').split(',').map((s) => cleanText(s)).filter(Boolean),
        imageUrl: String(raw.image_url || '').trim(),
        imageAltHi: cleanText(raw.image_alt_hi || ''),
        isActive: isActive ?? true,
      };

      if (pType === 'loose') {
        if (raw.variant_label || raw.unit_value || raw.price || raw.mrp) {
          errors.push(`Row ${rowNumber}: this is a loose product — fill 'price_per_unit', not 'price' or packaged columns`);
        }
        const pPaise = parseRupees(raw.price_per_unit);
        const per = parseSignedQty(raw.price_unit);
        if (!pPaise || pPaise < 1) errors.push(`Row ${rowNumber}: Invalid price_per_unit`);
        if (per.error || !per.base || per.base < 1) errors.push(`Row ${rowNumber}: ${per.error || 'Invalid price_unit'}`);
        const baseUnit = per.baseUnit;
        const displayUnit = per.parsed?.unit && ['kg', 'g', 'l', 'ml', 'piece', 'packet'].includes(per.parsed.unit) ? per.parsed.unit : baseUnit;

        const mrpPaise = raw.mrp_per_unit ? parseRupees(raw.mrp_per_unit) : null;
        if (raw.mrp_per_unit && (!mrpPaise || mrpPaise < 1)) errors.push(`Row ${rowNumber}: Invalid mrp_per_unit`);

        const minQ = parseSignedQty(raw.min_qty, baseUnit);
        const stepQ = parseSignedQty(raw.step_qty, baseUnit);
        const maxQ = parseSignedQty(raw.max_qty, baseUnit);
        if (minQ.error || !minQ.base) errors.push(`Row ${rowNumber}: min_qty — ${minQ.error || 'required'}`);
        if (stepQ.error || !stepQ.base) errors.push(`Row ${rowNumber}: step_qty — ${stepQ.error || 'required'}`);
        if (maxQ.error || !maxQ.base) errors.push(`Row ${rowNumber}: max_qty — ${maxQ.error || 'required'}`);

        const presets = String(raw.quick_qtys || '')
          .split(',')
          .map((s) => parseSignedQty(s, baseUnit))
          .filter((r) => !r.error && r.base > 0)
          .map((r) => r.base)
          .filter((n, i, a) => a.indexOf(n) === i)
          .sort((a, b) => a - b);

        const allowCustom = parseBoolCell(raw.allow_custom_qty, true);
        if (allowCustom === null) errors.push(`Row ${rowNumber}: Invalid allow_custom_qty`);

        const stockQ = raw.stock ? parseSignedQty(raw.stock, baseUnit) : { empty: true };
        if (stockQ.error || (stockQ.base !== undefined && stockQ.base < 0)) {
          errors.push(`Row ${rowNumber}: stock — ${stockQ.error || 'cannot be negative'}`);
        }
        const lowQ = raw.low_stock_threshold ? parseSignedQty(raw.low_stock_threshold, baseUnit) : { empty: true };
        if (lowQ.error || (lowQ.base !== undefined && lowQ.base < 0)) {
          errors.push(`Row ${rowNumber}: low_stock_threshold — ${lowQ.error || 'invalid'}`);
        }

        if (errors.length === 0) {
          const loose = {
            baseUnit,
            displayUnit,
            rate: { pricePaise: pPaise, perQty: per.base },
            ...(mrpPaise ? { mrpRate: { pricePaise: mrpPaise, perQty: per.base } } : {}),
            minQty: minQ.base,
            stepQty: stepQ.base,
            maxQty: maxQ.base,
            presetQtys: presets,
            allowCustomQty: allowCustom,
          };
          const errs = validateLooseConfig(loose);
          if (errs.length) {
            errors.push(`Row ${rowNumber}: Loose config error (${errs.map((e) => `${e.field}:${e.code}`).join(', ')})`);
          } else {
            normalized.loose = loose;
            normalized.stock = stockQ.base;
            normalized.lowStockThreshold = lowQ.base ?? null;
          }
        }
      } else {
        if (raw.price_per_unit || raw.price_unit || raw.min_qty || raw.step_qty || raw.max_qty || raw.quick_qtys) {
          errors.push(`Row ${rowNumber}: Packaged row must leave loose columns empty`);
        }
        const unit = String(raw.unit || '').trim().toLowerCase();
        if (!UNITS.includes(unit)) errors.push(`Row ${rowNumber}: Invalid unit "${raw.unit}"`);
        const unitValue = Number(raw.unit_value);
        if (!Number.isFinite(unitValue) || unitValue <= 0) errors.push(`Row ${rowNumber}: Invalid unit_value`);
        const price = parseRupees(raw.price);
        const mrp = parseRupees(raw.mrp);
        if (price === null) errors.push(`Row ${rowNumber}: Invalid price "${raw.price}"`);
        if (mrp === null) errors.push(`Row ${rowNumber}: Invalid mrp "${raw.mrp}"`);
        if (price !== null && mrp !== null && price > mrp) errors.push(`Row ${rowNumber}: price cannot exceed mrp`);
        const stockP = raw.stock ? parsePackStockInt(raw.stock, false) : { empty: true };
        if (stockP.error) errors.push(`Row ${rowNumber}: ${stockP.error}`);
        const lowP = raw.low_stock_threshold ? parsePackStockInt(raw.low_stock_threshold, false) : { empty: true };
        if (lowP.error) errors.push(`Row ${rowNumber}: ${lowP.error}`);

        if (errors.length === 0) {
          normalized.label = cleanText(raw.variant_label || `${unitValue} ${unit}`);
          normalized.unitValue = unitValue;
          normalized.unit = unit;
          normalized.price = price;
          normalized.mrp = mrp;
          normalized.stock = stockP.value;
          normalized.lowStockThreshold = lowP.value ?? null;
        }
      }

      if (errors.length === 0) {
        if (existing) {
          const v = existing.variant;
          const diff = [];
          if (pType === 'loose') {
            if (normalized.loose.rate.pricePaise !== v.loose?.rate?.pricePaise) {
              diff.push(`₹${paiseToRupeeCell(v.loose.rate.pricePaise)}/${v.loose.displayUnit} → ₹${paiseToRupeeCell(normalized.loose.rate.pricePaise)}/${normalized.loose.displayUnit}`);
            }
            if (normalized.stock !== undefined && normalized.stock !== v.stock) {
              diff.push(`stock ${formatQuantity(v.stock, v.loose.baseUnit)} → ${formatQuantity(normalized.stock, normalized.loose.baseUnit)}`);
            }
          } else {
            if (normalized.price !== v.price) diff.push(`price ₹${paiseToRupeeCell(v.price)} → ₹${paiseToRupeeCell(normalized.price)}`);
            if (normalized.stock !== undefined && normalized.stock !== v.stock) diff.push(`stock ${v.stock} → ${normalized.stock}`);
          }
          if (normalized.nameHi && normalized.nameHi !== existing.product.nameHi) diff.push('name_hi updated');
          const action = diff.length ? 'update' : 'unchanged';
          summary[action] += 1;
          parsedRows.push({ rowNumber, sku, action, diff: formatDiff(diff), rowErrors: [], raw, normalized });
          continue;
        } else {
          summary.create += 1;
          parsedRows.push({
            rowNumber,
            sku,
            action: 'create',
            diff: `New ${pType} SKU`,
            rowErrors: [],
            raw,
            normalized,
          });
          continue;
        }
      }
    }

    summary.errors += 1;
    parsedRows.push({ rowNumber, sku, action: 'error', diff: '', rowErrors: errors, raw, normalized: null });
  }

  const job = await ImportJob.create({
    uploadedBy: adminUser._id,
    fileName: file.originalname || 'import',
    fileHash,
    type,
    status: 'previewed',
    summary,
    warnings,
    rows: parsedRows,
  });

  return toImportJobDTO(job.toObject());
}

export function toImportJobDTO(j) {
  return {
    id: String(j._id),
    fileName: j.fileName,
    type: j.type,
    mode: j.mode,
    status: j.status,
    summary: j.summary,
    warnings: j.warnings || [],
    appliedAt: j.appliedAt ? new Date(j.appliedAt).toISOString() : null,
    createdAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
    rows: (j.rows || []).map((r) => ({
      rowNumber: r.rowNumber,
      sku: r.sku,
      action: r.action,
      diff: r.diff || '',
      errors: r.rowErrors || [],
    })),
  };
}

export async function getImportJob(jobId) {
  const job = await ImportJob.findById(jobId).lean();
  if (!job) throw ApiError.notFound('Import job not found', 'NOT_FOUND');
  return toImportJobDTO(job);
}

export async function applyImportJob(jobId, { mode = 'safe_update', stockMode = 'set', onlyIfNoErrors = false }, adminUser) {
  const job = await ImportJob.findById(jobId);
  if (!job) throw ApiError.notFound('Import job not found', 'NOT_FOUND');
  if (job.status === 'applied') {
    throw ApiError.coded(409, 'IMPORT_ALREADY_APPLIED', 'This import preview has already been applied.');
  }
  if (job.status !== 'previewed') {
    throw ApiError.coded(409, 'IMPORT_INVALID_STATE', `Import job cannot be applied in status "${job.status}".`);
  }
  if (onlyIfNoErrors && job.summary.errors > 0) {
    throw ApiError.coded(400, 'IMPORT_HAS_ERRORS', 'Fix all row errors before applying.');
  }

  const events = [];
  let appliedCount = 0;

  await withInventoryTransaction(async (session) => {
    for (const row of job.rows) {
      if (row.action === 'error' || !row.normalized) continue;
      if (row.action === 'create' && mode === 'safe_update') continue;

      const n = row.normalized;
      if (job.type === 'stock_price') {
        const product = await Product.findOne({ 'variants._id': n.variantId }).session(session);
        if (!product) continue;
        const v = product.variants.id(n.variantId);
        if (!v) continue;

        let changedMeta = false;
        if (n.kind === 'loose') {
          if (n.rate) {
            v.loose.rate = n.rate;
            changedMeta = true;
          }
          if (n.mrpRate) {
            v.loose.mrpRate = n.mrpRate;
            changedMeta = true;
          }
        } else {
          if (n.price !== undefined) {
            v.price = n.price;
            changedMeta = true;
          }
          if (n.mrp !== undefined) {
            v.mrp = n.mrp;
            changedMeta = true;
          }
        }
        if (n.isActive !== undefined) {
          v.isActive = n.isActive;
          changedMeta = true;
        }
        if (changedMeta) await product.save({ session });

        if (n.stockSetTo !== undefined || n.stockDelta !== undefined) {
          const res = await change(
            {
              variantId: v._id,
              ...(n.stockSetTo !== undefined ? { setTo: n.stockSetTo } : { delta: n.stockDelta }),
              reason: 'csv_import',
              importJobId: job._id,
              actor: { type: 'admin', userId: adminUser._id },
              note: `Import ${job.fileName} row ${row.rowNumber}`,
            },
            { session },
          );
          events.push(res);
        }
        appliedCount += 1;
      } else {
        // Full products import
        const existingProd = await Product.findOne({ 'variants.sku': n.sku }).session(session);
        if (existingProd) {
          const v = existingProd.variants.find((x) => x.sku === n.sku);
          existingProd.name = n.productName;
          if (n.nameHi) existingProd.nameHi = n.nameHi;
          if (n.brand) existingProd.brand = n.brand;
          if (n.description) existingProd.description = n.description;
          if (n.descriptionHi) existingProd.descriptionHi = n.descriptionHi;
          if (n.keywordsHi?.length) existingProd.searchKeywordsHi = n.keywordsHi;
          if (n.imageUrl) existingProd.images = [{ url: n.imageUrl, publicId: '', altEn: n.productName, altHi: n.imageAltHi || n.nameHi || '' }];
          if (n.productType === 'loose') {
            v.loose = n.loose;
          } else {
            v.label = n.label;
            v.unitValue = n.unitValue;
            v.unit = n.unit;
            v.price = n.price;
            v.mrp = n.mrp;
          }
          v.lowStockThreshold = n.lowStockThreshold;
          v.isActive = n.isActive;
          await existingProd.save({ session });

          if (n.stock !== undefined) {
            const res = await change(
              {
                variantId: v._id,
                ...(stockMode === 'adjust' ? { delta: n.stock } : { setTo: n.stock }),
                reason: 'csv_import',
                importJobId: job._id,
                actor: { type: 'admin', userId: adminUser._id },
                note: `Import ${job.fileName} row ${row.rowNumber}`,
              },
              { session },
            );
            events.push(res);
          }
          appliedCount += 1;
        } else if (mode === 'create_update') {
          let groupProd = await Product.findOne({ slug: n.productGroup }).session(session);
          const newVarData =
            n.productType === 'loose'
              ? {
                  kind: 'loose',
                  label: `1 ${n.loose.displayUnit}`,
                  unitValue: 1,
                  unit: n.loose.displayUnit,
                  sku: n.sku,
                  mrp: 0,
                  price: 0,
                  stock: 0,
                  stockVersion: 0,
                  lowStockThreshold: n.lowStockThreshold,
                  isActive: n.isActive,
                  loose: n.loose,
                }
              : {
                  kind: 'packaged',
                  label: n.label,
                  unitValue: n.unitValue,
                  unit: n.unit,
                  sku: n.sku,
                  mrp: n.mrp,
                  price: n.price,
                  stock: 0,
                  stockVersion: 0,
                  lowStockThreshold: n.lowStockThreshold,
                  isActive: n.isActive,
                };

          if (groupProd) {
            groupProd.variants.push(newVarData);
            await groupProd.save({ session });
          } else {
            const [created] = await Product.create(
              [
                {
                  name: n.productName,
                  nameHi: n.nameHi,
                  slug: n.productGroup,
                  brand: n.brand,
                  category: n.categoryId,
                  description: n.description,
                  descriptionHi: n.descriptionHi,
                  images: n.imageUrl
                    ? [{ url: n.imageUrl, publicId: '', altEn: n.productName, altHi: n.imageAltHi || n.nameHi || '' }]
                    : [],
                  tags: n.tags,
                  searchKeywordsHi: n.keywordsHi,
                  variants: [newVarData],
                  isActive: true,
                },
              ],
              { session },
            );
            groupProd = created;
          }
          const createdVar = groupProd.variants.find((x) => x.sku === n.sku);
          if (n.stock && n.stock > 0) {
            const res = await change(
              {
                variantId: createdVar._id,
                delta: n.stock,
                reason: 'csv_import',
                importJobId: job._id,
                actor: { type: 'admin', userId: adminUser._id },
                note: `Import ${job.fileName} row ${row.rowNumber}`,
              },
              { session },
            );
            events.push(res);
          }
          appliedCount += 1;
        }
      }
    }

    job.mode = mode;
    job.status = 'applied';
    job.appliedAt = new Date();
    await job.save({ session });
  });

  if (events.length) publishInventoryEvents(events);
  return { job: toImportJobDTO(job.toObject()), appliedCount };
}

export async function exportImportErrorsCsv(jobId) {
  const job = await ImportJob.findById(jobId).lean();
  if (!job) throw ApiError.notFound('Import job not found', 'NOT_FOUND');

  const errorRows = (job.rows || []).filter((r) => r.action === 'error');
  const cols = job.type === 'products' ? [...PRODUCT_COLUMNS, 'error'] : [...STOCK_PRICE_COLUMNS, 'error'];
  const body = errorRows.map((r) =>
    cols.map((c) => (c === 'error' ? csvSafeCell((r.rowErrors || []).join('; ')) : csvSafeCell(r.raw?.[c] ?? ''))),
  );
  const csv = withUtf8Bom(stringifyCsv([cols, ...body]));
  return { filename: `${job.type}-errors.csv`, buffer: Buffer.from(csv, 'utf8') };
}

export async function exportProductsFile(ext) {
  if (!['xlsx', 'csv'].includes(ext)) throw ApiError.badRequest('Invalid export format');
  const products = await Product.find({}).populate('category', 'slug').sort({ name: 1 }).lean();
  const rows = [];

  for (const p of products) {
    const img = p.images?.[0] || {};
    for (const v of p.variants || []) {
      const isLoose = (v.kind || 'packaged') === 'loose' && v.loose;
      const obj = isLoose
        ? {
            sku: v.sku,
            product_name: p.name,
            brand: p.brand || '',
            category_slug: p.category?.slug || '',
            product_type: 'loose',
            variant_label: '',
            unit_value: '',
            unit: '',
            mrp: '',
            price: '',
            price_per_unit: paiseToRupeeCell(v.loose.rate.pricePaise),
            price_unit: formatQuantity(v.loose.rate.perQty, v.loose.baseUnit),
            mrp_per_unit: v.loose.mrpRate ? paiseToRupeeCell(v.loose.mrpRate.pricePaise) : '',
            min_qty: formatQuantity(v.loose.minQty, v.loose.baseUnit),
            step_qty: formatQuantity(v.loose.stepQty, v.loose.baseUnit),
            max_qty: formatQuantity(v.loose.maxQty, v.loose.baseUnit),
            quick_qtys: (v.loose.presetQtys || []).map((q) => formatQuantity(q, v.loose.baseUnit)).join(', '),
            allow_custom_qty: v.loose.allowCustomQty !== false ? 'yes' : 'no',
            stock: formatQuantity(v.stock, v.loose.baseUnit),
            low_stock_threshold: v.lowStockThreshold != null ? formatQuantity(v.lowStockThreshold, v.loose.baseUnit) : '',
            is_active: v.isActive !== false ? 'yes' : 'no',
            name_hi: p.nameHi || '',
            description: p.description || '',
            description_hi: p.descriptionHi || '',
            tags: (p.tags || []).join(', '),
            keywords_hi: (p.searchKeywordsHi || []).join(', '),
            image_url: img.url || '',
            image_alt_hi: img.altHi || '',
            product_group: p.slug,
          }
        : {
            sku: v.sku,
            product_name: p.name,
            brand: p.brand || '',
            category_slug: p.category?.slug || '',
            product_type: 'packaged',
            variant_label: v.label,
            unit_value: String(v.unitValue),
            unit: v.unit,
            mrp: paiseToRupeeCell(v.mrp),
            price: paiseToRupeeCell(v.price),
            price_per_unit: '',
            price_unit: '',
            mrp_per_unit: '',
            min_qty: '',
            step_qty: '',
            max_qty: '',
            quick_qtys: '',
            allow_custom_qty: '',
            stock: String(v.stock),
            low_stock_threshold: v.lowStockThreshold != null ? String(v.lowStockThreshold) : '',
            is_active: v.isActive !== false ? 'yes' : 'no',
            name_hi: p.nameHi || '',
            description: p.description || '',
            description_hi: p.descriptionHi || '',
            tags: (p.tags || []).join(', '),
            keywords_hi: (p.searchKeywordsHi || []).join(', '),
            image_url: img.url || '',
            image_alt_hi: img.altHi || '',
            product_group: p.slug,
          };
      rows.push(PRODUCT_COLUMNS.map((c) => csvSafeCell(obj[c] ?? '')));
    }
  }

  if (ext === 'csv') {
    const csv = withUtf8Bom(stringifyCsv([PRODUCT_COLUMNS, ...rows]));
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: 'products-export.csv',
      buffer: Buffer.from(csv, 'utf8'),
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Products');
  ws.addRow(PRODUCT_COLUMNS);
  ws.getRow(1).font = { bold: true };
  rows.forEach((r) => ws.addRow(r));
  return {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: 'products-export.xlsx',
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
  };
}

export async function exportOrdersFile(ext, { from, to } = {}) {
  if (!['xlsx', 'csv'].includes(ext)) throw ApiError.badRequest('Invalid export format');
  const filter = {};
  if (from || to) {
    filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  }
  const orders = await Order.find(filter).populate('user', 'name phone').sort({ createdAt: -1 }).lean();
  const cols = [
    'order_id',
    'created_at',
    'status',
    'customer_name',
    'phone',
    'delivery_method',
    'slot_date',
    'slot_label',
    'sku',
    'item_name',
    'product_type',
    'qty_label',
    'line_total_rs',
    'grand_total_rs',
    'payment_method',
    'payment_status',
    'refund_status',
  ];
  const rows = [];
  for (const o of orders) {
    for (const it of o.items || []) {
      const qtyLabel =
        it.kind === 'loose' ? formatQuantity(it.qty, it.stockUnit) : `${it.qty} × ${it.variantLabel || 'pack'}`;
      rows.push(
        [
          o.orderId,
          o.createdAt ? new Date(o.createdAt).toISOString() : '',
          o.status,
          o.shippingAddress?.name || o.user?.name || '',
          o.shippingAddress?.phone || o.user?.phone || '',
          o.deliveryMethod,
          o.deliverySlot?.date || '',
          o.deliverySlot?.label || '',
          it.sku,
          it.name,
          it.kind || 'packaged',
          qtyLabel,
          paiseToRupeeCell(it.lineTotal),
          paiseToRupeeCell(o.pricing?.grandTotal || 0),
          o.payment?.method || '',
          o.payment?.status || '',
          o.refund?.status || '',
        ].map(csvSafeCell),
      );
    }
  }

  if (ext === 'csv') {
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: 'orders-export.csv',
      buffer: Buffer.from(withUtf8Bom(stringifyCsv([cols, ...rows])), 'utf8'),
    };
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Orders');
  ws.addRow(cols);
  ws.getRow(1).font = { bold: true };
  rows.forEach((r) => ws.addRow(r));
  return {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: 'orders-export.xlsx',
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
  };
}

export async function exportInventoryMovementsCsv() {
  const movements = await InventoryMovement.find({}).sort({ createdAt: -1 }).limit(10_000).lean();
  const cols = ['created_at', 'sku', 'product_name', 'kind', 'stock_unit', 'previous_stock', 'delta', 'new_stock', 'reason', 'actor_type', 'note'];
  const rows = movements.map((m) =>
    [
      m.createdAt ? new Date(m.createdAt).toISOString() : '',
      m.sku,
      m.productName,
      m.kind,
      m.stockUnit,
      m.kind === 'loose' ? formatQuantity(m.previousStock, m.stockUnit) : m.previousStock,
      m.kind === 'loose' ? `${m.delta >= 0 ? '+' : '-'}${formatQuantity(Math.abs(m.delta), m.stockUnit)}` : m.delta,
      m.kind === 'loose' ? formatQuantity(m.newStock, m.stockUnit) : m.newStock,
      m.reason,
      m.actorType,
      m.note || '',
    ].map(csvSafeCell),
  );
  return {
    filename: 'inventory-movements.csv',
    buffer: Buffer.from(withUtf8Bom(stringifyCsv([cols, ...rows])), 'utf8'),
  };
}
