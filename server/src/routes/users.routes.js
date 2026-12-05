import { Router } from 'express';
import { z } from 'zod';
import { checkOrigin, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { updatePreferences } from '../controllers/auth.controller.js';

const router = Router();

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

export default router;
