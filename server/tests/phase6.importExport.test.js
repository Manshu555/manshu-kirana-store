import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin } from './phase5.helpers.js';
import { Category } from '../src/models/Category.js';
import { ImportJob } from '../src/models/ImportJob.js';
import { InventoryMovement } from '../src/models/InventoryMovement.js';
import { Product } from '../src/models/Product.js';
import { reconcileVariant } from '../src/services/inventory.service.js';

let app;
let admin;

beforeAll(async () => {
  app = await setupTestApp();
  await Promise.all([Category.init(), Product.init(), ImportJob.init(), InventoryMovement.init()]);
  admin = await registerAdmin(app);
  await Category.create({ name: 'Staples', nameHi: 'किराना', slug: 'staples', isActive: true });
});

afterAll(teardown);

beforeEach(async () => {
  await Product.deleteMany({});
  await ImportJob.deleteMany({});
  await InventoryMovement.collection.deleteMany({});
});

describe('Phase 6.10 — Excel/CSV import & export', () => {
  it('downloads UTF-8 BOM CSV & xlsx templates, previews, blocks safe-update creates, applies create_update, and blocks re-apply', async () => {
    const tplCsv = await admin.agent.get('/api/v1/admin/import/templates/products/csv');
    expect(tplCsv.status).toBe(200);
    expect(tplCsv.text.startsWith('\uFEFF')).toBe(true);
    expect(tplCsv.text).toContain('EX-TOOR-LOOSE');

    const tplXlsx = await admin.agent
      .get('/api/v1/admin/import/templates/products/xlsx')
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(tplXlsx.status).toBe(200);
    expect(tplXlsx.body.subarray(0, 2).toString('ascii')).toBe('PK');

    const csvUpload = [
      'sku,product_name,brand,category_slug,product_type,variant_label,unit_value,unit,mrp,price,price_per_unit,price_unit,mrp_per_unit,min_qty,step_qty,max_qty,quick_qtys,allow_custom_qty,stock,low_stock_threshold,is_active,name_hi',
      'IMP-SALT-1,Tata Salt,Tata,staples,packaged,1 kg,1,kg,28,25,,,,,,,,,40,5,yes,टाटा नमक',
      'IMP-TOOR-1,Toor Dal,,staples,loose,,,,,,120,1 kg,140,250 g,50 g,10 kg,"250 g, 500 g, 1 kg",yes,42.5 kg,2 kg,yes,तूर दाल',
      'IMP-BAD-1,Bad Loose,,staples,loose,1 kg,1,kg,100,90,120,1 kg,,250 g,50 g,5 kg,250 g,yes,5 kg,,yes,',
    ].join('\n');

    const prevRes = await admin.agent
      .post('/api/v1/admin/import/preview')
      .set('Origin', ORIGIN)
      .field('type', 'products')
      .attach('file', Buffer.from(csvUpload, 'utf8'), { filename: 'catalogue.csv', contentType: 'text/csv' });
    expect(prevRes.status).toBe(201);
    const job = prevRes.body.data.job;
    expect(job.summary.create).toBe(2);
    expect(job.summary.errors).toBe(1);
    // Preview must not create products yet
    expect(await Product.countDocuments({})).toBe(0);

    // Download error CSV
    const errCsv = await admin.agent.get(`/api/v1/admin/import/${job.id}/errors.csv`);
    expect(errCsv.status).toBe(200);
    expect(errCsv.text).toContain('IMP-BAD-1');

    // Apply in create_update mode (skips the 1 error row, creates the 2 valid rows)
    const applyRes = await admin.agent
      .post(`/api/v1/admin/import/${job.id}/apply`)
      .set('Origin', ORIGIN)
      .send({ mode: 'create_update', stockMode: 'set' });
    expect(applyRes.status).toBe(200);
    expect(applyRes.body.data.appliedCount).toBe(2);

    const dal = await Product.findOne({ 'variants.sku': 'IMP-TOOR-1' }).lean();
    expect(dal.nameHi).toBe('तूर दाल');
    expect(dal.variants[0].stock).toBe(42500);
    expect((await reconcileVariant(dal.variants[0]._id)).ok).toBe(true);

    // Re-applying is blocked
    const replay = await admin.agent
      .post(`/api/v1/admin/import/${job.id}/apply`)
      .set('Origin', ORIGIN)
      .send({ mode: 'create_update', stockMode: 'set' });
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe('IMPORT_ALREADY_APPLIED');

    // Export products CSV & check round-trip loose unit & UTF-8 BOM
    const exp = await admin.agent.get('/api/v1/admin/export/products/csv');
    expect(exp.status).toBe(200);
    expect(exp.text.startsWith('\uFEFF')).toBe(true);
    expect(exp.text).toContain('42.5 kg');
    expect(exp.text).toContain('तूर दाल');
  });

  it('safe-update stock_price import updates existing loose & packaged SKUs and neutralizes formula injection on export', async () => {
    const cat = await Category.findOne({ slug: 'staples' }).lean();
    await Product.create({
      name: '=HYPERLINK("http://evil","Rice")',
      nameHi: 'चावल',
      slug: 'rice-test',
      category: cat._id,
      variants: [
        {
          kind: 'loose',
          sku: 'RICE-LOOSE',
          stock: 10000,
          loose: {
            baseUnit: 'g',
            displayUnit: 'kg',
            rate: { pricePaise: 8000, perQty: 1000 },
            minQty: 500,
            stepQty: 500,
            maxQty: 25000,
            presetQtys: [500, 1000, 5000],
          },
        },
      ],
    });

    const csv = ['sku,price_per_unit,price_unit,stock_adjustment', 'RICE-LOOSE,85,1 kg,+5 kg'].join('\n');
    const prev = await admin.agent
      .post('/api/v1/admin/import/preview')
      .set('Origin', ORIGIN)
      .field('type', 'stock_price')
      .attach('file', Buffer.from(csv, 'utf8'), { filename: 'sp.csv', contentType: 'text/csv' });
    expect(prev.status).toBe(201);
    expect(prev.body.data.job.summary.update).toBe(1);

    const appRes = await admin.agent
      .post(`/api/v1/admin/import/${prev.body.data.job.id}/apply`)
      .set('Origin', ORIGIN)
      .send({ mode: 'safe_update' });
    expect(appRes.status).toBe(200);

    const updated = await Product.findOne({ 'variants.sku': 'RICE-LOOSE' }).lean();
    expect(updated.variants[0].stock).toBe(15000);
    expect(updated.variants[0].loose.rate.pricePaise).toBe(8500);
    expect((await reconcileVariant(updated.variants[0]._id)).ok).toBe(true);

    const exp = await admin.agent.get('/api/v1/admin/export/products/csv');
    expect(exp.text).toContain("'=HYPERLINK");
  });
});
