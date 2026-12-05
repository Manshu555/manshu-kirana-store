import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, pickPackaged, registerAgent } from './phase5.helpers.js';
import { Product } from '../src/models/Product.js';
import { Review } from '../src/models/Review.js';
import { publicAuthorName, registerReviewEligibility } from '../src/services/review.service.js';

let app;
let unregister = null;

beforeAll(async () => {
  app = await setupTestApp();
  await Review.init();
}, 120_000);
afterAll(teardown);
afterEach(() => {
  unregister?.();
  unregister = null;
});

/**
 * Temporary stand-in for Phase 4's Order lookup: "delivered" purchases are listed here.
 * The real resolver will query Order { user, status: 'delivered', 'items.product' }.
 */
function allowDelivered(pairs) {
  const set = new Set(pairs.map(([u, p]) => `${u}:${p}`));
  unregister = registerReviewEligibility(async (userId, productId) =>
    set.has(`${userId}:${productId}`) ? { orderId: String(new mongoose.Types.ObjectId()) } : null,
  );
}

const post = (agent, productId, body, origin = ORIGIN) => agent.post(`/api/v1/products/${productId}/reviews`).set('Origin', origin).send(body);

describe('POST /products/:id/reviews — authorization and eligibility', () => {
  it('401 when logged out', async () => {
    const { productId } = await pickPackaged(40);
    const r = await request(app).post(`/api/v1/products/${productId}/reviews`).set('Origin', ORIGIN).send({ rating: 5 });
    expect(r.status).toBe(401);
  });

  it('403 REVIEW_NOT_ELIGIBLE for a customer with no delivered order (real Order lookup)', async () => {
    const { productId } = await pickPackaged(40);
    const { agent } = await registerAgent(app, 'rv0');
    const r = await post(agent, productId, { rating: 5 });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('REVIEW_NOT_ELIGIBLE');
    expect(await Review.countDocuments({ product: productId })).toBe(0);
  });

  it('403 for a customer without a delivered order of this product; 403 for a bad origin', async () => {
    const { productId } = await pickPackaged(41);
    const buyer = await registerAgent(app, 'rv1');
    const stranger = await registerAgent(app, 'rv2');
    allowDelivered([[buyer.userId, productId]]);
    expect((await post(stranger.agent, productId, { rating: 4 })).body.code).toBe('REVIEW_NOT_ELIGIBLE');
    expect((await post(buyer.agent, productId, { rating: 4 }, 'https://evil.example')).status).toBe(403);
  });
});

describe('POST /products/:id/reviews — valid, invalid and duplicate submissions', () => {
  it('creates a verified review, updates the product rating and appears in the public list', async () => {
    const { productId, product } = await pickPackaged(42);
    const buyer = await registerAgent(app, 'asha');
    allowDelivered([[buyer.userId, productId]]);
    const r = await post(buyer.agent, productId, { rating: 4, title: '  Fresh   dal ', comment: 'Good quality.​' });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ rating: 4, title: 'Fresh dal', comment: 'Good quality.', verifiedPurchase: true });
    expect(r.body.data.authorName).toBe(publicAuthorName('asha Tester'));
    expect(r.body.data.authorName).toBe('asha T.');

    const p = await Product.findById(productId).lean();
    expect(p).toMatchObject({ ratingCount: 1, ratingAvg: 4 });
    const list = await request(app).get(`/api/v1/products/${product.slug}/reviews`).expect(200);
    expect(list.body.data.summary).toMatchObject({ count: 1, average: 4 });
    expect(list.body.data.items[0]).toEqual(r.body.data);
  });

  it('rejects invalid input', async () => {
    const { productId } = await pickPackaged(43);
    const buyer = await registerAgent(app, 'rv3');
    allowDelivered([[buyer.userId, productId]]);
    for (const body of [{}, { rating: 0 }, { rating: 6 }, { rating: 2.5 }, { rating: '5' }, { rating: 5, comment: 'x'.repeat(1001) }, { rating: 5, title: 'y'.repeat(101) }]) {
      const r = await post(buyer.agent, productId, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    // the client cannot set server-owned fields
    const spoof = await post(buyer.agent, productId, { rating: 5, verifiedPurchase: false, isPublished: true, user: buyer.userId });
    expect(spoof.status).toBe(400);
    const link = await post(buyer.agent, productId, { rating: 5, comment: 'Cheap here: https://spam.example' });
    expect(link.body.code).toBe('REVIEW_LINKS_NOT_ALLOWED');
    expect((await post(buyer.agent, 'abc', { rating: 5 })).status).toBe(400);
    expect((await post(buyer.agent, String(new mongoose.Types.ObjectId()), { rating: 5 })).body.code).toBe('PRODUCT_NOT_FOUND');
    expect(await Review.countDocuments({ product: productId })).toBe(0);
  });

  it('one review per customer per product, also under parallel submissions', async () => {
    const { productId } = await pickPackaged(44);
    const buyer = await registerAgent(app, 'rv4');
    const other = await registerAgent(app, 'rv5');
    allowDelivered([
      [buyer.userId, productId],
      [other.userId, productId],
    ]);
    const results = await Promise.all(Array.from({ length: 6 }, () => post(buyer.agent, productId, { rating: 5 })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'REVIEW_EXISTS')).toBe(true);
    expect((await post(buyer.agent, productId, { rating: 1 })).body.code).toBe('REVIEW_EXISTS');

    expect((await post(other.agent, productId, { rating: 2 })).status).toBe(201);
    const p = await Product.findById(productId).lean();
    expect(p).toMatchObject({ ratingCount: 2, ratingAvg: 3.5 });
    expect(await Review.countDocuments({ product: productId })).toBe(2);
  }, 60_000);
});
