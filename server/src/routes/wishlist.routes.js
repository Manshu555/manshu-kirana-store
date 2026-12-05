import { Router } from 'express';
import { z } from 'zod';
import { checkOrigin, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  deleteWishlistItem,
  fetchWishlist,
  postWishlistItem,
} from '../controllers/wishlist.controller.js';

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

router.get('/', protect, fetchWishlist);

router.post(
  '/:productId',
  protect,
  checkOrigin,
  validate({ params: z.object({ productId: objectId }) }),
  postWishlistItem,
);

router.delete(
  '/:productId',
  protect,
  checkOrigin,
  validate({ params: z.object({ productId: objectId }) }),
  deleteWishlistItem,
);

export default router;
