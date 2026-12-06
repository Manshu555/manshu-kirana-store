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
