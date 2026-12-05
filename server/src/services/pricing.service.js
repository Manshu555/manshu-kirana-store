import { LIMITS, isSafeInt } from '@mks/shared/limits';
import { PriceError, lineMrp, linePrice, sumPaise } from '@mks/shared/pricing';
import { formatQuantity } from '@mks/shared/quantity';
import { validateQty } from '@mks/shared/looseRules';
import { Product } from '../models/Product.js';
import { StoreSettings } from '../models/StoreSettings.js';
import { stockStatus, toVariantDTO } from './catalog.service.js';
import { ApiError } from '../utils/ApiError.js';

const HI_UNIT_LABELS = { g: 'ग्राम', kg: 'किलो', ml: 'मि.ली.', l: 'लीटर', piece: 'पीस', packet: 'पैकेट', pack: 'पैक', dozen: 'दर्जन' };

/**
 * Single source of truth for cart pricing and stock/rule revalidation (ARCHITECTURE.md §5.1, §5.7).
 * Never trusts client-supplied prices, discounts or stock values.
 * All totals are computed in integer paise via @mks/shared BigInt helpers.
 */
export async function computeCart(rawItems = [], { deliveryMethod = 'home_delivery', pincode = null } = {}) {
  const settings = await StoreSettings.get();
  const list = Array.isArray(rawItems) ? rawItems : [];
  if (list.length > LIMITS.LINES_MAX) {
    throw ApiError.coded(400, 'VALIDATION_FAILED', `Cart cannot exceed ${LIMITS.LINES_MAX} lines`);
  }

  const variantIds = list.map((i) => i.variantId).filter(Boolean);
  const products = variantIds.length
    ? await Product.find({ 'variants._id': { $in: variantIds } })
        .populate('category', 'name nameHi slug color icon isActive')
        .lean()
    : [];

  const byVariantId = new Map();
  for (const p of products) {
    for (const v of p.variants || []) {
      byVariantId.set(String(v._id), { product: p, variant: v });
    }
  }

  const items = [];
  const lineTotals = [];
  const lineMrps = [];
  let itemCount = 0;

  for (const entry of list) {
    const vid = String(entry.variantId);
    const qty = entry.qty;
    const found = byVariantId.get(vid);

    if (!found || !found.product.isActive || !found.product.category?.isActive || !found.variant.isActive) {
      items.push({
        productId: found ? String(found.product._id) : entry.product ? String(entry.product) : null,
        variantId: vid,
        kind: found?.variant?.kind || 'packaged',
        qty: isSafeInt(qty) && qty > 0 ? qty : 1,
        available: false,
        unavailable: true,
        name: found?.product?.name || 'Unavailable item',
        nameHi: found?.product?.nameHi || '',
        brand: found?.product?.brand || '',
        slug: found?.product?.slug || '',
        image: found?.product?.images?.[0]?.url || '',
        categoryColor: found?.product?.category?.color || null,
        categoryIcon: found?.product?.category?.icon || null,
        label: found?.variant?.label || '',
        price: 0,
        mrp: 0,
        lineTotal: 0,
        lineMrp: 0,
        stock: 0,
        maxQty: 0,
        stockUnit: found?.variant?.kind === 'loose' ? found.variant.loose?.baseUnit || 'g' : 'pack',
        stockStatus: 'out_of_stock',
        flags: [{ code: 'UNAVAILABLE', params: {} }],
      });
      continue;
    }

    const { product, variant } = found;
    const dto = toVariantDTO(variant, settings.defaultLowStockThreshold, settings.defaultLooseLowStock);
    const isLoose = dto.kind === 'loose';
    const flags = [];

    const ruleErr = validateQty(variant, qty);
    if (ruleErr) {
      flags.push({ code: ruleErr.code, params: ruleErr.params });
    }
    if (variant.stock < qty) {
      flags.push({ code: 'INSUFFICIENT_STOCK', params: { available: variant.stock, unit: dto.stockUnit } });
    }

    let computedTotal = 0;
    let computedMrp = 0;
    if (!ruleErr) {
      try {
        computedTotal = linePrice(variant, qty);
        computedMrp = lineMrp(variant, qty) ?? computedTotal;
      } catch (e) {
        if (e instanceof PriceError) {
          flags.push({ code: e.code, params: e.params });
        } else {
          throw e;
        }
      }
    }

    const validLine = flags.length === 0;
    if (validLine) {
      lineTotals.push(computedTotal);
      lineMrps.push(computedMrp);
      itemCount += isLoose ? 1 : qty;
    }

    const ceiling = isLoose
      ? Math.min(dto.loose.maxQty, LIMITS.LOOSE_QTY_MAX[dto.loose.baseUnit] ?? 50_000)
      : LIMITS.PACKS_PER_LINE_MAX;
    const maxQty = Math.min(variant.stock, ceiling);

    items.push({
      productId: String(product._id),
      variantId: dto.id,
      kind: dto.kind,
      qty,
      qtyLabel: isLoose ? formatQuantity(qty, dto.loose.baseUnit) : `${qty} × ${dto.label}`,
      qtyLabelHi: isLoose ? formatQuantity(qty, dto.loose.baseUnit, { labels: HI_UNIT_LABELS }) : '',
      available: validLine,
      unavailable: false,
      name: product.name,
      nameHi: product.nameHi || '',
      brand: product.brand || '',
      slug: product.slug,
      image: product.images?.[0]?.url || '',
      categoryColor: product.category?.color || null,
      categoryIcon: product.category?.icon || null,
      label: dto.label,
      loose: dto.loose || undefined,
      price: dto.price,
      mrp: dto.mrp,
      discountPct: dto.discountPct,
      lineTotal: computedTotal,
      lineMrp: computedMrp,
      stock: dto.stock,
      maxQty,
      stockUnit: dto.stockUnit,
      stockStatus: stockStatus(variant, settings.defaultLowStockThreshold, settings.defaultLooseLowStock),
      flags,
    });
  }

  let itemsTotal;
  let mrpTotal;
  try {
    itemsTotal = sumPaise(lineTotals, LIMITS.ORDER_TOTAL_MAX, 'ORDER_TOTAL_TOO_LARGE');
    mrpTotal = sumPaise(lineMrps, LIMITS.ORDER_TOTAL_MAX * 2, 'ORDER_TOTAL_TOO_LARGE');
  } catch (e) {
    if (e instanceof PriceError) throw ApiError.coded(400, e.code, 'Order total exceeds limit', e.params);
    throw e;
  }

  const savings = Math.max(0, mrpTotal - itemsTotal);
  const freeDeliveryAbove = settings.freeDeliveryAbove ?? 0;
  const area = pincode ? settings.deliveryPincodes.find((p) => p.pincode === pincode && p.isActive) : null;
  const pincodeServed = deliveryMethod !== 'home_delivery' || !pincode ? true : Boolean(area) && settings.deliveryEnabled;
  const baseDeliveryFee = area?.fee ?? settings.deliveryFee ?? 0;
  const deliveryFee =
    itemsTotal === 0 || deliveryMethod === 'store_pickup' || (freeDeliveryAbove > 0 && itemsTotal >= freeDeliveryAbove)
      ? 0
      : baseDeliveryFee;

  let grandTotal;
  try {
    grandTotal = sumPaise([itemsTotal, deliveryFee], LIMITS.ORDER_TOTAL_MAX, 'ORDER_TOTAL_TOO_LARGE');
  } catch (e) {
    if (e instanceof PriceError) throw ApiError.coded(400, e.code, 'Order total exceeds limit', e.params);
    throw e;
  }

  const minOrderAmount = settings.minOrderAmount ?? 0;
  const belowMinOrder = itemsTotal > 0 && itemsTotal < minOrderAmount;
  const issues = items
    .filter((i) => !i.available)
    .map((i) => ({
      variantId: i.variantId,
      productId: i.productId,
      name: i.name,
      nameHi: i.nameHi,
      kind: i.kind,
      qty: i.qty,
      flags: i.flags,
    }));
  const hasIssues = issues.length > 0;

  return {
    items,
    summary: {
      itemCount,
      itemsTotal,
      mrpTotal,
      savings,
      deliveryFee,
      freeDeliveryAbove,
      toFreeDelivery: Math.max(0, freeDeliveryAbove - itemsTotal),
      minOrderAmount,
      belowMinOrder,
      pincodeServed,
      deliveryArea: area?.area || null,
      grandTotal,
      hasIssues,
      canCheckout: items.length > 0 && !hasIssues && !belowMinOrder && pincodeServed,
    },
    validation: {
      valid: items.length > 0 && !hasIssues,
      issues,
    },
  };
}
