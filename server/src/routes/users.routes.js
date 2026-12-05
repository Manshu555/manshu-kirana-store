import { Router } from 'express';
import { z } from 'zod';
import { isValidCoordinates } from '@mks/shared/geo';
import { checkOrigin, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { updatePreferences } from '../controllers/auth.controller.js';
import {
  deleteMyAddress,
  getMyAddresses,
  patchDefaultAddress,
  patchMyAddress,
  postMyAddress,
} from '../controllers/address.controller.js';

const router = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid address id');

// Map pin: validated here and again by the model. Distance/eligibility are never accepted from the client.
const coordinatesBody = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  })
  .strict()
  .refine((c) => isValidCoordinates(c), { message: 'Invalid map location' });

const addressBody = z.object({
  label: z.string().trim().min(1).max(30).optional().default('Home'),
  name: z.string().trim().min(2).max(60),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
  line1: z.string().trim().min(3).max(160),
  line2: z.string().trim().max(160).optional().default(''),
  landmark: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().min(2).max(60),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode'),
  deliveryInstructions: z.string().trim().max(200).optional().default(''),
  coordinates: coordinatesBody.nullable().optional(),
  formattedAddress: z.string().trim().max(300).optional().default(''),
  isDefault: z.boolean().optional(),
});

const addressPatchBody = z.object({
  label: z.string().trim().min(1).max(30).optional(),
  name: z.string().trim().min(2).max(60).optional(),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number').optional(),
  line1: z.string().trim().min(3).max(160).optional(),
  line2: z.string().trim().max(160).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(60).optional(),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode').optional(),
  deliveryInstructions: z.string().trim().max(200).optional(),
  coordinates: coordinatesBody.nullable().optional(),
  formattedAddress: z.string().trim().max(300).optional(),
  isDefault: z.boolean().optional(),
});

router.patch(
  '/me/preferences',
  protect,
  checkOrigin,
  validate({
    body: z.object({
      language: z.enum(['en', 'hi']).optional(),
      largeText: z.boolean().optional(),
      audioHints: z.boolean().optional(),
      visualMode: z.boolean().optional(),
    }),
  }),
  updatePreferences,
);

router.get('/me/addresses', protect, getMyAddresses);
router.post('/me/addresses', protect, checkOrigin, validate({ body: addressBody }), postMyAddress);
router.patch(
  '/me/addresses/:addressId',
  protect,
  checkOrigin,
  validate({ params: z.object({ addressId: objectId }), body: addressPatchBody }),
  patchMyAddress,
);
router.patch(
  '/me/addresses/:addressId/default',
  protect,
  checkOrigin,
  validate({ params: z.object({ addressId: objectId }) }),
  patchDefaultAddress,
);
router.delete(
  '/me/addresses/:addressId',
  protect,
  checkOrigin,
  validate({ params: z.object({ addressId: objectId }) }),
  deleteMyAddress,
);

export default router;
