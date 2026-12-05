import { Router } from 'express';
import { z } from 'zod';
import { LIMITS } from '@mks/shared/limits';
import { checkOrigin, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  deleteCart,
  deleteCartItem,
  fetchCart,
  patchCartItem,
  postCartItem,
  postCartMerge,
  postCartMergeRevert,
  putCart,
  quoteCart,
} from '../controllers/cart.controller.js';

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const mergeIdSchema = z.string().trim().min(8).max(80).regex(/^[A-Za-z0-9_-]+$/, 'Invalid merge id');
const itemSchema = z.object({ variantId: objectId, productId: objectId.optional(), qty: z.any() });
const deliveryMethod = z.enum(['home_delivery', 'store_pickup']).optional();
const pincode = z.string().trim().regex(/^\d{6}$/, 'Invalid pincode').optional();

router.get('/', protect, validate({ query: z.object({ deliveryMethod, pincode }) }), fetchCart);

router.put(
  '/',
  protect,
  checkOrigin,
  validate({ body: z.object({ items: z.array(itemSchema).max(LIMITS.LINES_MAX) }) }),
  putCart,
);

router.delete('/', protect, checkOrigin, deleteCart);

router.post('/items', protect, checkOrigin, validate({ body: itemSchema }), postCartItem);

router.patch(
  '/items/:variantId',
  protect,
  checkOrigin,
  validate({
    params: z.object({ variantId: objectId }),
    body: z.object({ qty: z.any() }),
  }),
  patchCartItem,
);

router.delete(
  '/items/:variantId',
  protect,
  checkOrigin,
  validate({ params: z.object({ variantId: objectId }) }),
  deleteCartItem,
);

router.post(
  '/quote',
  checkOrigin,
  validate({
    body: z.object({
      items: z.array(itemSchema).max(LIMITS.LINES_MAX),
      deliveryMethod,
      pincode,
    }),
  }),
  quoteCart,
);

router.post(
  '/merge',
  protect,
  checkOrigin,
  validate({
    body: z.object({
      mergeId: mergeIdSchema,
      items: z.array(itemSchema).max(LIMITS.LINES_MAX),
      deliveryMethod,
      pincode,
    }),
  }),
  postCartMerge,
);

router.post(
  '/merge/:mergeId/revert',
  protect,
  checkOrigin,
  validate({
    params: z.object({ mergeId: mergeIdSchema }),
    body: z
      .object({
        keep: z.enum(['saved', 'device']).optional().default('saved'),
        deliveryMethod,
        pincode,
      })
      .optional()
      .default({ keep: 'saved' }),
  }),
  postCartMergeRevert,
);

export default router;
