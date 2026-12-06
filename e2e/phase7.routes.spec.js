// Delivery routes — admin page and the driver Mini App page, in a real browser.
// Runs against the local dev servers only (in-memory database, no Telegram bot token, no OSRM):
// nothing here can reach Telegram, a routing server or a real customer.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { E2E_ADMIN } from '../playwright.config.js';

async function loginAsAdmin(page) {
  const res = await page.request.post('/api/v1/auth/login', { data: { email: E2E_ADMIN.email, password: E2E_ADMIN.password } });
  expect(res.status(), 'The dev server needs DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD from playwright.config.js').toBe(200);
  expect((await page.request.patch('/api/v1/users/me/preferences', { data: { language: 'en' } })).status()).toBe(200);
}

async function expectAxeClean(page, name) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${name}: ${v.id} — ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
  expect(bad, bad.join('\n')).toEqual([]);
}

test.describe('delivery routes — access', () => {
  test('route and delivery-person APIs refuse anyone who is not an admin', async ({ request }) => {
    for (const path of ['/api/v1/admin/routes', '/api/v1/admin/delivery-persons', '/api/v1/admin/routes/eligible-orders']) {
      expect((await request.get(path)).status(), path).toBe(401);
    }
    // The driver API needs a driver session (from Telegram), not a cookie
    expect((await request.get('/api/v1/driver/route')).status()).toBe(401);
    // Without a bot token the webhook does not exist
    expect((await request.post('/api/v1/telegram/webhook', { data: { update_id: 1 } })).status()).toBe(404);
  });

  test('logged out: /admin/routes goes to login', async ({ page }) => {
    await page.goto('/admin/routes');
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('delivery routes — admin page', () => {
  test('tabs work, a delivery person can be added, and the page is accessible', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/admin/routes');
    await expect(page.getByRole('heading', { level: 1, name: 'Delivery routes' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Plan a route' })).toHaveAttribute('aria-selected', 'true');
    await expectAxeClean(page, 'plan tab');

    await page.getByRole('tab', { name: 'Delivery people' }).click();
    const name = `E2E Rider ${Date.now().toString(36)}`;
    await page.getByLabel('Name').fill(name);
    await page.getByRole('button', { name: 'Add' }).click();
    const row = page.getByRole('listitem').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Telegram not linked');
    // No bot username on the dev server: asking for a link explains it instead of making one
    await row.getByRole('button', { name: 'Telegram link' }).click();
    await expect(page.getByText(/TELEGRAM_BOT_USERNAME|Telegram is not set up/i).first()).toBeVisible();
    await expectAxeClean(page, 'people tab');

    await page.getByRole('tab', { name: 'Routes' }).click();
    await expect(page.getByRole('heading', { name: 'Routes', exact: true })).toBeVisible();
    await expectAxeClean(page, 'routes tab');
  });
});

test.describe('delivery routes — driver Mini App page', () => {
  test('outside Telegram it only asks to open it from the bot, and loads no admin or store chrome', async ({ page }) => {
    await page.goto('/driver');
    await expect(page.getByText('Open this page from the Manshu Kirana delivery bot in Telegram.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start delivery' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /cart/i })).toHaveCount(0);
    await expectAxeClean(page, 'driver outside Telegram');
  });
});

test.describe('delivery boy portal & Admin UPI QR collection', () => {
  test('delivery boy sees only Admin-packed orders, shows Admin UPI QR for exact amount, and marks Delivered', async ({ browser }) => {
    const adminCtx = await browser.newContext();
    const custCtx = await browser.newContext();
    const boyCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    const custPage = await custCtx.newPage();
    const boyPage = await boyCtx.newPage();

    try {
      await loginAsAdmin(adminPage);

      // 1. Admin configures Store UPI ID
      const settingsRes = await adminPage.request.get('/api/v1/admin/settings');
      expect(settingsRes.status()).toBe(200);
      const cur = (await settingsRes.json()).data.settings;
      await adminPage.request.put('/api/v1/admin/settings', {
        data: {
          storeName: cur.storeName,
          upiId: 'manshu@okaxis',
          upiPayeeName: 'Manshu Kirana Store',
          minOrderAmount: 100,
          deliveryPincodes: [{ pincode: '110001', area: 'Central', isActive: true }],
        },
      });

      // 2. Register a customer and place a COD order
      const custEmail = `e2e_cust_qr_${Date.now()}@example.com`;
      await custPage.request.post('/api/v1/auth/register', {
        data: { name: 'QR Customer', email: custEmail, password: 'CustPass123' },
      });
      const addrRes = await custPage.request.post('/api/v1/users/me/addresses', {
        data: {
          label: 'Home',
          name: 'QR Customer',
          phone: '9876543210',
          line1: '12 Bazaar Road',
          city: 'Delhi',
          pincode: '110001',
          isDefault: true,
        },
      });
      const addressId = (await addrRes.json()).data.address.id;
      const prods = (await (await custPage.request.get('/api/v1/products?limit=5')).json()).data.items;
      const pkg = prods.find((p) => (p.variants || []).some((v) => v.kind !== 'loose' && v.stock > 0));
      const variantId = pkg.variants.find((v) => v.kind !== 'loose' && v.stock > 0).id;
      await custPage.request.put('/api/v1/cart', { data: { items: [{ variantId, qty: 1 }] } });
      const slots = (await (await custPage.request.get('/api/v1/store/slots?method=home_delivery&pincode=110001')).json()).data.slots;
      const slot = slots.find((s) => s.available);
      const ordRes = await custPage.request.post('/api/v1/orders', {
        data: {
          addressId,
          deliveryMethod: 'home_delivery',
          slot: { date: slot.date, windowId: slot.windowId },
          paymentMethod: 'cod',
          idempotencyKey: `qr-${Date.now()}`,
        },
      });
      expect(ordRes.status()).toBe(201);
      const order = (await ordRes.json()).data.order;

      // 3. Register a user and promote to Delivery Boy via Admin
      const boyEmail = `e2e_dboy_${Date.now()}@example.com`;
      const regBoy = await boyPage.request.post('/api/v1/auth/register', {
        data: { name: 'Raju Rider', email: boyEmail, password: 'BoyPass123' },
      });
      const boyId = (await regBoy.json()).data.user.id;
      await adminPage.request.patch(`/api/v1/admin/customers/${boyId}/role`, { data: { role: 'delivery' } });

      // 4. Confirm order (still not Packed -> must not appear on /delivery)
      await adminPage.request.patch(`/api/v1/admin/orders/${order.orderId}/status`, { data: { status: 'Confirmed' } });

      await boyPage.addInitScript(() => {
        localStorage.setItem('mks_lang', 'en');
      });
      await boyPage.goto('/login');
      await boyPage.getByLabel('Email address').fill(boyEmail);
      await boyPage.getByLabel('Password', { exact: true }).fill('BoyPass123');
      await boyPage.getByRole('button', { name: 'Log in' }).click();
      await expect(boyPage).toHaveURL(/\/delivery$/);
      await expect(boyPage.getByText('No packed orders right now')).toBeVisible();

      // 5. Admin marks order Packed -> Admin Orders shows "Delivery & Payment: Delivery Boy" (no Mark Delivered button)
      await adminPage.request.patch(`/api/v1/admin/orders/${order.orderId}/packing`, {
        data: { packedItems: order.items.map((it) => ({ variantId: it.variantId, qty: it.qty })), markPacked: true },
      });

      await adminPage.goto('/admin/orders');
      await expect(adminPage.getByText(order.orderId)).toBeVisible();
      await expect(adminPage.getByText('Delivery & Payment: Delivery Boy')).toBeVisible();
      await expect(adminPage.getByRole('button', { name: 'Mark Delivered' })).toHaveCount(0);

      await boyPage.getByRole('button', { name: 'Refresh' }).click();
      await expect(boyPage.getByText(order.orderId)).toBeVisible();
      await expectAxeClean(boyPage, 'delivery portal');

      // 6. Delivery Boy opens Admin UPI QR modal, checks QR code, confirms UPI payment -> Delivered
      await boyPage.getByRole('button', { name: /Show Admin UPI QR/i }).click();
      const modal = boyPage.getByRole('dialog', { name: 'Scan & Pay to Store Admin' });
      await expect(modal).toBeVisible();
      await expect(modal.getByText('manshu@okaxis')).toBeVisible();
      await expect(modal.locator(`img[alt="UPI QR ${order.orderId}"]`)).toHaveAttribute('src', /^data:image\/png;base64,/);

      await modal.getByLabel(/UPI Ref/i).fill('UTR1234');
      await modal.getByRole('button', { name: /UPI Received & Mark Delivered/i }).click();
      await expect(modal).toHaveCount(0);
      await expect(boyPage.getByText('Delivered · Paid via Admin UPI QR')).toBeVisible();

      // 7. Delivery Boy cannot open /admin
      await boyPage.goto('/admin');
      await expect(boyPage).toHaveURL(/\/$/);
    } finally {
      await Promise.all([adminCtx.close(), custCtx.close(), boyCtx.close()]);
    }
  });
});
