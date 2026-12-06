import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { E2E_ADMIN } from '../playwright.config.js';

async function loginAsAdmin(page) {
  const res = await page.request.post('/api/v1/auth/login', {
    data: { email: E2E_ADMIN.email, password: E2E_ADMIN.password },
  });
  expect(res.status()).toBe(200);
  await page.request.patch('/api/v1/users/me/preferences', { data: { language: 'en' } });
}

async function expectAxeClean(page, name) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const bad = violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${name}: ${v.id}`);
  expect(bad, bad.join('\n')).toEqual([]);
}

test.describe('Admin Delivery Cash Collection UI & Authorization', () => {
  test('denies unauthenticated access to cash collection API and redirects UI to login', async ({
    request,
    page,
  }) => {
    expect((await request.get('/api/v1/admin/cash-collections')).status()).toBe(401);
    expect(
      (
        await request.post('/api/v1/admin/cash-collections/settlements', {
          data: { driverId: '000000000000000000000000', amountPaise: 100 },
        })
      ).status(),
    ).toBe(401);

    await page.goto('/admin/cash-collections');
    await expect(page).toHaveURL(/\/login/);
  });

  test('renders Admin Cash Collection page, tabs, CSV export, and passes WCAG accessibility audit', async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto('/admin/cash-collections');

    await expect(page.getByRole('heading', { level: 1, name: 'Driver Cash Collection' })).toBeVisible();
    await expect(page.getByText('COD cash collected', { exact: true })).toBeVisible();
    await expect(page.getByText('Total outstanding cash', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Export CSV/i })).toBeVisible();

    await expectAxeClean(page, 'cash collection overview');

    await page.getByRole('tab', { name: 'Individual COD orders' }).click();
    await expect(page.getByRole('tab', { name: 'Individual COD orders' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Settlement history' }).click();
    await expect(page.getByRole('tab', { name: 'Settlement history' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Adjustments' }).click();
    await expect(page.getByRole('tab', { name: 'Adjustments' })).toHaveAttribute('aria-selected', 'true');
    await expectAxeClean(page, 'cash collection tabs');
  });
});
