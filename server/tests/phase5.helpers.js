import request from 'supertest';
import { Product } from '../src/models/Product.js';
import { User } from '../src/models/User.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { change } from '../src/services/inventory.service.js';

export const ORIGIN = 'http://localhost:5173';
let seq = 0;

/** Registers a customer and returns a cookie-carrying supertest agent plus the user id. */
export async function registerAgent(app, label = 'user') {
  seq += 1;
  const email = `${label}.${process.pid}.${seq}@example.com`;
  const agent = request.agent(app);
  const res = await agent
    .post('/api/v1/auth/register')
    .set('Origin', ORIGIN)
    .send({ name: `${label} Tester`, email, password: 'Secret#1234' });
  if (res.status !== 201) throw new Error(`register failed ${res.status}: ${JSON.stringify(res.body)}`);
  const user = await User.findOne({ email }).lean();
  return { agent, userId: String(user._id), email };
}

export async function registerAdmin(app) {
  const a = await registerAgent(app, 'admin');
  await User.updateOne({ _id: a.userId }, { $set: { role: 'admin' } });
  return a;
}

/** First active packaged variant with a distinct product (skip = how many to skip). */
export async function pickPackaged(skip = 0) {
  const products = await Product.find({ isActive: true, 'variants.kind': { $ne: 'loose' } }).sort({ _id: 1 }).skip(skip).limit(1).lean();
  const p = products[0];
  const v = p.variants.find((x) => (x.kind || 'packaged') === 'packaged' && x.isActive);
  return { product: p, variant: v, productId: String(p._id), variantId: String(v._id) };
}

export async function pickLoose(skip = 0) {
  const products = await Product.find({ isActive: true, 'variants.kind': 'loose' }).sort({ _id: 1 }).skip(skip).limit(1).lean();
  const p = products[0];
  const v = p.variants.find((x) => x.kind === 'loose');
  return { product: p, variant: v, productId: String(p._id), variantId: String(v._id) };
}

/** Sets stock through the inventory service (so the ledger stays consistent). */
export async function setStock(variantId, setTo) {
  const current = await currentStock(variantId);
  if (current === setTo) return null;
  return change({ variantId, setTo, reason: 'restock', actor: { type: 'system' } });
}

export async function currentStock(variantId) {
  const p = await Product.findOne({ 'variants._id': variantId }, { variants: { $elemMatch: { _id: variantId } } }).lean();
  return p.variants[0].stock;
}

export async function movementsFor(variantId) {
  return InventoryMovement.find({ variantId }).sort({ stockVersion: 1 }).lean();
}
