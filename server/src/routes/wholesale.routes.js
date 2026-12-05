import { Router } from 'express';
import { z } from 'zod';
import { checkOrigin, optionalProtect, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  applyWholesaleAccountMe,
  applyWholesaleBodySchema,
  deleteWholesaleCartItemMe,
  deleteWholesaleCartMe,
  getWholesaleAccountMe,
  getWholesaleCartMe,
  getWholesaleCratesMe,
  getWholesaleSchedule,
  patchWholesaleCartItemMe,
  patchWholesaleCartNotesMe,
  postWholesaleCartItemMe,
  postWholesaleCartQuote,
  wholesaleCartItemBodySchema,
  wholesaleCartNotesBodySchema,
  wholesaleCartQuerySchema,
  wholesaleCartQuoteBodySchema,
  wholesaleScheduleQuerySchema,
} from '../controllers/wholesale.controller.js';

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

router.get('/schedule', optionalProtect, validate({ query: wholesaleScheduleQuerySchema }), getWholesaleSchedule);

router.get('/account', protect, getWholesaleAccountMe);
router.post('/account/apply', protect, checkOrigin, validate({ body: applyWholesaleBodySchema }), applyWholesaleAccountMe);
router.get('/crates', protect, getWholesaleCratesMe);

router.get('/cart', protect, validate({ query: wholesaleCartQuerySchema }), getWholesaleCartMe);
router.post('/cart/items', protect, checkOrigin, validate({ body: wholesaleCartItemBodySchema }), postWholesaleCartItemMe);
router.patch(
  '/cart/items/:variantId',
  protect,
  checkOrigin,
  validate({ params: z.object({ variantId: objectId }), body: z.object({ qty: z.any() }) }),
  patchWholesaleCartItemMe,
);
router.delete(
  '/cart/items/:variantId',
  protect,
  checkOrigin,
  validate({ params: z.object({ variantId: objectId }) }),
  deleteWholesaleCartItemMe,
);
router.delete('/cart', protect, checkOrigin, deleteWholesaleCartMe);
router.patch('/cart/notes', protect, checkOrigin, validate({ body: wholesaleCartNotesBodySchema }), patchWholesaleCartNotesMe);
router.post('/cart/quote', optionalProtect, checkOrigin, validate({ body: wholesaleCartQuoteBodySchema }), postWholesaleCartQuote);

export default router;
