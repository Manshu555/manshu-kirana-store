import { z } from 'zod';
import {
  createAdminCategory,
  deleteAdminCategory,
  listAdminCategories,
  updateAdminCategory,
} from '../services/adminCategories.service.js';
import { objectId } from '../validators/adminProducts.validators.js';

const tileImageSchema = z
  .object({
    url: z.string().trim().max(500).optional().default(''),
    publicId: z.string().trim().max(200).optional().default(''),
    altEn: z.string().trim().max(120).optional().default(''),
    altHi: z.string().trim().max(120).optional().default(''),
  })
  .strict();

export const upsertCategoryBodySchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    nameHi: z.string().trim().max(60).optional().default(''),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]{2,80}$/)
      .optional(),
    description: z.string().trim().max(300).optional().default(''),
    descriptionHi: z.string().trim().max(300).optional().default(''),
    shortLabel: z.string().trim().max(20).optional().default(''),
    shortLabelHi: z.string().trim().max(20).optional().default(''),
    tileImage: tileImageSchema.optional().default({}),
    showOnHome: z.boolean().optional().default(true),
    homeOrder: z.number().int().min(0).max(10_000).optional().default(0),
    image: z.string().trim().max(500).optional().default(''),
    color: z.string().trim().max(30).optional().default('#EEF8F0'),
    icon: z.string().trim().max(40).optional().default('ShoppingBasket'),
    sortOrder: z.number().int().min(-1000).max(10_000).optional().default(0),
    parent: objectId.nullable().optional().default(null),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export async function listCategoriesAdmin(_req, res) {
  const items = await listAdminCategories();
  res.json({ success: true, data: { items } });
}

export async function createCategoryAdmin(req, res) {
  const category = await createAdminCategory(req.valid.body);
  res.status(201).json({ success: true, data: { category } });
}

export async function updateCategoryAdmin(req, res) {
  const category = await updateAdminCategory(req.valid.params.id, req.valid.body);
  res.json({ success: true, data: { category } });
}

export async function deleteCategoryAdmin(req, res) {
  const data = await deleteAdminCategory(req.valid.params.id);
  res.json({ success: true, data });
}
