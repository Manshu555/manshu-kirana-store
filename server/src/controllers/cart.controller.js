import { isSafeInt } from '@mks/shared/limits';
import { computeCart } from '../services/pricing.service.js';
import {
  addCartItem,
  clearUserCart,
  getCart,
  mergeGuestCart,
  removeCartItem,
  replaceCart,
  revertCartMerge,
  setCartItemQty,
} from '../services/cart.service.js';
import { ApiError } from '../utils/ApiError.js';

export async function fetchCart(req, res) {
  const { deliveryMethod, pincode } = req.valid.query;
  const data = await getCart(req.user._id, { deliveryMethod, pincode });
  res.json({ success: true, data });
}

export async function putCart(req, res) {
  const data = await replaceCart(req.user._id, req.valid.body.items);
  res.json({ success: true, data });
}

export async function postCartItem(req, res) {
  const data = await addCartItem(req.user._id, req.valid.body);
  res.json({ success: true, data });
}

export async function patchCartItem(req, res) {
  const data = await setCartItemQty(req.user._id, {
    variantId: req.valid.params.variantId,
    qty: req.valid.body.qty,
  });
  res.json({ success: true, data });
}

export async function deleteCartItem(req, res) {
  const data = await removeCartItem(req.user._id, req.valid.params.variantId);
  res.json({ success: true, data });
}

export async function deleteCart(req, res) {
  const data = await clearUserCart(req.user._id);
  res.json({ success: true, data });
}

export async function quoteCart(req, res) {
  const { items, deliveryMethod, pincode } = req.valid.body;
  for (const item of items) {
    if (!isSafeInt(item.qty) || item.qty <= 0) {
      throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
    }
  }
  const data = await computeCart(items, { deliveryMethod, pincode });
  res.json({ success: true, data });
}

export async function postCartMerge(req, res) {
  const { mergeId, items, deliveryMethod, pincode } = req.valid.body;
  for (const item of items) {
    if (!isSafeInt(item.qty) || item.qty <= 0) {
      throw ApiError.coded(400, 'QTY_NOT_INTEGER', 'Please choose a valid quantity');
    }
  }
  const data = await mergeGuestCart(req.user._id, { mergeId, items, deliveryMethod, pincode });
  res.json({ success: true, data });
}

export async function postCartMergeRevert(req, res) {
  const { mergeId } = req.valid.params;
  const { keep, deliveryMethod, pincode } = req.valid.body;
  const data = await revertCartMerge(req.user._id, { mergeId, keep, deliveryMethod, pincode });
  res.json({ success: true, data });
}
