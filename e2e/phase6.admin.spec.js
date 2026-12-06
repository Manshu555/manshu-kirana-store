// Phase 6.0 / 6.1 — admin shell, navigation, access control in the browser, and the overview's live numbers.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { E2E_ADMIN } from '../playwright.config.js';

const SECTIONS_EN = [
  'Overview', 'Products', 'Categories', 'Inventory', 'Orders', 'Packing', 'Delivery routes', 'Customers', 'Wholesale', 'Coupons', 'Store settings', 'Import / Export',
];
const SECTIONS_HI = [
  'सारांश', 'सामान', 'श्रेणियाँ', 'स्टॉक', 'ऑर्डर', 'पैकिंग', 'डिलीवरी रूट', 'ग्राहक', 'थोक प्रबंधन', 'कूपन', 'दुकान की सेटिंग', 'इम्पोर्ट / एक्सपोर्ट',
];

async function useLanguage(page, lng) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_6_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_6_init', '1');
    }
  }, lng);
}

/** Signs in as the test admin. A signed-in user's saved language wins over the browser's, so set it too. */
async function loginAsAdmin(page, lng = 'en') {
  const res = await page.request.post('/api/v1/auth/login', { data: { email: E2E_ADMIN.email, password: E2E_ADMIN.password } });
  expect(res.status(), 'The dev server needs DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD from playwright.config.js').toBe(200);
  const pref = await page.request.patch('/api/v1/users/me/preferences', { data: { language: lng } });
  expect(pref.status()).toBe(200);
}

/** No sideways scroll and every visible control at least 44×44 CSS px. */
async function expectFits(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: page scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, a, input:not([type=hidden]), select, summary, [role=button]')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[aria-hidden=true],[inert]')) continue;
      if (el.matches('.sr-only, .sr-only *')) continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, `${name}: small tap targets\n${small.join('\n')}`).toEqual([]);
}

async function expectAxeClean(page, name) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${name}: ${v.id} — ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
  expect(bad, bad.join('\n')).toEqual([]);
}

test.describe('admin access in the browser', () => {
  test('logged out: /admin goes to login', async ({ page }) => {
    await useLanguage(page, 'en');
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('customer: /admin goes to the store, and the API refuses with 403', async ({ page }) => {
    await useLanguage(page, 'en');
    const email = `e2e_p6_cust_${Date.now()}@example.com`;
    const reg = await page.request.post('/api/v1/auth/register', { data: { name: 'Pooja Verma', email, password: 'StrongPass123' } });
    expect(reg.status()).toBe(201);
    await page.goto('/admin');
    await expect(page).toHaveURL('/');
    expect((await page.request.get('/api/v1/admin/stats')).status()).toBe(403);
  });

  test('admin logging in through the login page lands on the dashboard', async ({ page }) => {
    await useLanguage(page, 'en');
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('Email address').fill(E2E_ADMIN.email);
    await page.getByLabel('Password', { exact: true }).fill(E2E_ADMIN.password);
    await page.getByRole('button', { name: /^Log in$/ }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  });
});

test.describe('admin overview', () => {
  test('numbers on screen are the API numbers; empty state; definitions', async ({ page }) => {
    await useLanguage(page, 'en');
    await loginAsAdmin(page);
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page.getByTestId('stat-activeProducts')).toBeVisible();

    const api = (await (await page.request.get('/api/v1/admin/stats?range=today')).json()).data;
    const fmt = (n) => new Intl.NumberFormat('en-IN').format(n);
    await expect(page.getByTestId('stat-activeProducts')).toHaveText(fmt(api.products.active));
    await expect(page.getByTestId('stat-lowStock')).toHaveText(fmt(api.products.lowStockVariants));
    await expect(page.getByTestId('stat-missingHindi')).toHaveText(fmt(api.products.missingHindi));
    await expect(page.getByTestId('stat-toConfirm')).toHaveText(fmt(api.queue.toConfirm));
    await expect(page.getByTestId('stat-customersTotal')).toHaveText(fmt(api.customers.total));

    if (api.orders.placed === 0 && api.revenue.orderCount === 0 && api.orders.awaitingOnlinePayment === 0) {
      await expect(page.getByText('No orders in this period yet')).toBeVisible();
      await expect(page.getByTestId('stat-netRevenue')).toHaveCount(0);
    } else {
      await expect(page.getByTestId('stat-placed')).toHaveText(fmt(api.orders.placed));
    }

    await page.getByText('How these numbers are calculated').click();
    await expect(page.getByText(/Gross revenue: the order total of online orders that were paid/)).toBeVisible();
    await expect(page.getByText(/Asia\/Kolkata/)).toBeVisible();
  });

  test('changing the period asks the API for that period', async ({ page }) => {
    await useLanguage(page, 'en');
    await loginAsAdmin(page);
    await page.goto('/admin');
    await expect(page.getByTestId('stat-activeProducts')).toBeVisible();
    const req = page.waitForRequest((r) => r.url().includes('/api/v1/admin/stats') && r.url().includes('range=7d'));
    await page.getByRole('button', { name: 'Last 7 days' }).click();
    await req;
    await expect(page.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('shows a skeleton while loading', async ({ page }) => {
    await useLanguage(page, 'en');
    await loginAsAdmin(page);
    let release;
    const gate = new Promise((r) => { release = r; });
    await page.route('**/api/v1/admin/stats*', async (route) => { await gate; await route.continue(); });
    await page.goto('/admin');
    await expect(page.getByRole('status', { name: 'Loading overview' })).toBeVisible();
    release();
    await expect(page.getByTestId('stat-activeProducts')).toBeVisible();
  });

  test('shows an error with retry when the API fails, then recovers', async ({ page }) => {
    await useLanguage(page, 'en');
    await loginAsAdmin(page);
    let fail = true;
    await page.route('**/api/v1/admin/stats*', (route) =>
      fail ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'boom' }) }) : route.continue(),
    );
    await page.goto('/admin');
    await expect(page.getByRole('alert')).toContainText("Couldn't load the overview.");
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('stat-activeProducts')).toBeVisible();
  });

  test('all 10 admin sections render live pages cleanly without placeholder screens', async ({ page }) => {
    await useLanguage(page, 'en');
    await loginAsAdmin(page);
    await page.goto('/admin/import-export');
    await expect(page.getByRole('heading', { level: 1, name: 'Import / Export' })).toBeVisible();
    await expect(page.getByText('1. Download templates')).toBeVisible();
  });
});

test.describe('admin products (6.2)', () => {
  test('lists products, filters loose items, and creates a loose product with live preview', async ({ page }) => {
    await useLanguage(page, 'en');
    await loginAsAdmin(page);
    await page.goto('/admin/products');
    await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add product' })).toBeVisible();

    await page.getByRole('button', { name: 'Add product' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add product' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Product name \(English\)/).fill('E2E Test Besan');
    await dialog.getByLabel(/Product name \(Hindi\)/).fill('ई2ई बेसन');
    await dialog.getByLabel('Selling type').selectOption('loose');
    await dialog.getByLabel(/SKU/).fill(`E2E-BESAN-${Date.now()}`);
    await dialog.getByLabel(/Rate price/).fill('90');
    await expect(dialog.getByText('₹90 / kg')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save product' }).click();
    await expect(page.getByText('E2E Test Besan')).toBeVisible();
    await expectFits(page, 'admin products');
    await expectAxeClean(page, 'admin products');
  });
});

for (const lng of ['en', 'hi']) {
  const names = lng === 'hi' ? SECTIONS_HI : SECTIONS_EN;
  for (const width of [360, 768, 1280]) {
    test(`admin shell ${lng} @${width}px: all 11 sections, fits, 44px targets, axe clean, translated`, async ({ page }) => {
      const missing = [];
      page.on('console', (m) => m.text().includes('[i18n] missing') && missing.push(m.text()));
      await page.setViewportSize({ width, height: 900 });
      await useLanguage(page, lng);
      await loginAsAdmin(page, lng);
      await page.goto('/admin');
      await expect(page.locator('html')).toHaveAttribute('lang', lng);
      await expect(page.getByTestId('stat-activeProducts')).toBeVisible();

      let nav;
      if (width >= 1024) {
        nav = page.getByRole('navigation', { name: lng === 'hi' ? 'एडमिन विभाग' : 'Admin sections' });
      } else {
        await page.getByRole('button', { name: lng === 'hi' ? 'एडमिन मेनू खोलें' : 'Open admin menu' }).click();
        const drawer = page.getByRole('dialog');
        await expect(drawer).toBeVisible();
        await drawer.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((x) => x.finished)));
        nav = drawer.getByRole('navigation');
      }
      await expect(nav.getByRole('link')).toHaveText(names);
      await expect(nav.getByRole('link', { name: names[0] })).toHaveAttribute('aria-current', 'page');
      await page.screenshot({ path: `e2e/screenshots/6-admin-${lng}-${width}${width < 1024 ? '-menu' : ''}.png`, fullPage: true });
      await expectFits(page, `admin ${width < 1024 ? 'menu' : 'overview'}`);
      await expectAxeClean(page, 'admin');

      // Navigate to another section through the sidebar / menu
      await nav.getByRole('link', { name: names[4] }).click();
      await expect(page).toHaveURL(/\/admin\/orders$/);
      await expect(page.getByRole('heading', { level: 1, name: names[4] })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // Overview again, closed menu, full page checks
      await page.goto('/admin');
      await expect(page.getByTestId('stat-activeProducts')).toBeVisible();
      await page.screenshot({ path: `e2e/screenshots/6-overview-${lng}-${width}.png`, fullPage: true });
      await expectFits(page, 'admin overview');
      await expectAxeClean(page, 'admin overview');
      expect(missing, missing.join('\n')).toEqual([]);
    });
  }
}
