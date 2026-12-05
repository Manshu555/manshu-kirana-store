import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';

let app;
let admin;
let customer;

beforeAll(async () => {
  app = await setupTestApp();
  await Promise.all([Category.init(), Product.init()]);
  admin = await registerAdmin(app);
  customer = await registerAgent(app, 'p6cat_cust');
});

afterAll(teardown);

beforeEach(async () => {
  await Product.deleteMany({});
  await Category.deleteMany({});
});

describe('Phase 6.3 — Admin categories CRUD & usage guards', () => {
  it('blocks non-admin access', async () => {
    expect((await request(app).get('/api/v1/admin/categories')).status).toBe(401);
    expect((await customer.agent.get('/api/v1/admin/categories')).status).toBe(403);
  });

  it('creates, lists with product counts, and updates categories', async () => {
    const createRes = await admin.agent
      .post('/api/v1/admin/categories')
      .set('Origin', ORIGIN)
      .send({
        name: 'Spices & Masala',
        nameHi: 'मसाले',
        shortLabel: 'Spices',
        shortLabelHi: 'मसाले',
        sortOrder: 3,
        homeOrder: 2,
        showOnHome: true,
      });
    expect(createRes.status).toBe(201);
    const cat = createRes.body.data.category;
    expect(cat.slug).toBe('spices-and-masala');

    await Product.create({
      name: 'Haldi Powder',
      slug: 'haldi-powder',
      category: cat.id,
      variants: [{ label: '200 g', unitValue: 200, unit: 'g', sku: 'HALDI-200', mrp: 6000, price: 5500, stock: 10 }],
    });

    const listRes = await admin.agent.get('/api/v1/admin/categories');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items[0].productCount).toBe(1);

    const updateRes = await admin.agent
      .put(`/api/v1/admin/categories/${cat.id}`)
      .set('Origin', ORIGIN)
      .send({
        name: 'Spices & Masala',
        nameHi: 'पिसे मसाले',
        shortLabel: 'Spices',
        shortLabelHi: 'मसाले',
        isActive: true,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.category.nameHi).toBe('पिसे मसाले');
  });

  it('blocks hiding or deleting a category while products use it, then allows delete once empty', async () => {
    const c = await Category.create({ name: 'Dairy', slug: 'dairy', isActive: true });
    const p = await Product.create({
      name: 'Fresh Milk',
      slug: 'fresh-milk',
      category: c._id,
      variants: [{ label: '500 ml', unitValue: 500, unit: 'ml', sku: 'MILK-500', mrp: 3000, price: 2900, stock: 20 }],
    });

    const hideBlocked = await admin.agent
      .put(`/api/v1/admin/categories/${c._id}`)
      .set('Origin', ORIGIN)
      .send({ name: 'Dairy', isActive: false });
    expect(hideBlocked.status).toBe(409);
    expect(hideBlocked.body.code).toBe('CATEGORY_IN_USE');

    const delBlocked = await admin.agent
      .delete(`/api/v1/admin/categories/${c._id}`)
      .set('Origin', ORIGIN);
    expect(delBlocked.status).toBe(409);
    expect(delBlocked.body.code).toBe('CATEGORY_IN_USE');

    await Product.deleteOne({ _id: p._id });

    const delOk = await admin.agent
      .delete(`/api/v1/admin/categories/${c._id}`)
      .set('Origin', ORIGIN);
    expect(delOk.status).toBe(200);
    expect(await Category.findById(c._id)).toBeNull();
  });
});
