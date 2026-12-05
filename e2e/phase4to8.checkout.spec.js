import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Customer checkout, orders, cancellation & audio privacy (Phases 4, 7, 7A)', () => {
  test('registers customer, adds loose product, completes COD checkout, views order & cancels cleanly', async ({ page }) => {
    const email = `e2e_checkout_${Date.now()}@example.com`;
    await page.addInitScript(() => localStorage.setItem('mks_lang', 'en'));

    // Register via UI or API, then log in
    const reg = await page.request.post('/api/v1/auth/register', {
      data: { name: 'Asha Devi', email, phone: '9876543210', password: 'Password123' },
    });
    expect(reg.status()).toBe(201);

    await page.goto('/product/loose-toor-dal');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('radio', { name: /2\s*kg/ }).first().click();
    await page.getByRole('button', { name: 'Add to cart' }).first().click();

    await page.goto('/checkout');
    await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible();

    // Add delivery address inline
    await page.getByRole('button', { name: 'Add new address' }).click();
    await page.getByLabel("Receiver's name").fill('Asha Devi');
    await page.getByLabel('Mobile number').fill('9876543210');
    await page.getByLabel('House / Shop no., street, building').fill('42 Gandhi Nagar');
    await page.getByLabel('City / town').fill('Delhi');
    await page.getByLabel('Pincode (6 digits)').fill('110001');
    await page.getByRole('button', { name: 'Save address' }).click();

    const placeBtn = page.getByRole('button', { name: /Place order/ });
    await expect(placeBtn).toBeEnabled();

    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact))).toEqual([]);

    await placeBtn.click();
    await expect(page).toHaveURL(/\/orders\/MKS-.*\/success$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Order placed!' })).toBeVisible();

    await page.getByRole('link', { name: 'Track this order' }).click();
    await expect(page).toHaveURL(/\/orders\/MKS-/);
    await page.getByRole('button', { name: 'Cancel order' }).click();
    await page.getByRole('button', { name: 'Confirm cancellation' }).click();
    await expect(page.getByText('Cancelled').first()).toBeVisible();
  });

  test('voice search shows privacy notice before calling SpeechRecognition.start()', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('mks_lang', 'en');
      localStorage.removeItem('mks_voice_notice_ack');
      window.__sttStarted = 0;
      window.SpeechRecognition = function FakeRec() {
        this.start = () => {
          window.__sttStarted += 1;
        };
        this.stop = () => {};
        this.abort = () => {};
      };
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Search by voice' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Before using voice search' })).toBeVisible();
    expect(await page.evaluate(() => window.__sttStarted)).toBe(0);

    await page.getByRole('button', { name: 'Type instead' }).click();
    expect(await page.evaluate(() => window.__sttStarted)).toBe(0);
  });
});
