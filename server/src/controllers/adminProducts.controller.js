import {
  createAdminProduct,
  getAdminProduct,
  listAdminProducts,
  patchVariantPrice,
  patchVariantStock,
  previewLoosePrice,
  toggleProductStatus,
  updateAdminProduct,
} from '../services/adminProducts.service.js';
import { uploadProductImage } from '../services/cloudinary.service.js';

export async function listProductsAdmin(req, res) {
  const data = await listAdminProducts(req.valid.query);
  res.json({ success: true, data });
}

export async function getProductAdmin(req, res) {
  const product = await getAdminProduct(req.valid.params.id);
  res.json({ success: true, data: { product } });
}

export async function createProductAdmin(req, res) {
  const product = await createAdminProduct(req.valid.body, req.user);
  res.status(201).json({ success: true, data: { product } });
}

export async function updateProductAdmin(req, res) {
  const product = await updateAdminProduct(req.valid.params.id, req.valid.body, req.user);
  res.json({ success: true, data: { product } });
}

export async function previewLoosePriceAdmin(req, res) {
  const data = previewLoosePrice(req.valid.body);
  res.json({ success: true, data });
}

export async function patchVariantPriceAdmin(req, res) {
  const product = await patchVariantPrice(req.valid.params.id, req.valid.params.variantId, req.valid.body);
  res.json({ success: true, data: { product } });
}

export async function patchVariantStockAdmin(req, res) {
  const result = await patchVariantStock(req.valid.params.id, req.valid.params.variantId, req.valid.body, req.user);
  res.json({ success: true, data: result });
}

export async function patchProductStatusAdmin(req, res) {
  const product = await toggleProductStatus(req.valid.params.id, req.valid.body.isActive);
  res.json({ success: true, data: { product } });
}

export async function uploadImageAdmin(req, res) {
  const uploaded = await uploadProductImage({
    buffer: req.file.buffer,
    mimetype: req.file.mimetype,
  });
  res.status(201).json({ success: true, data: uploaded });
}
