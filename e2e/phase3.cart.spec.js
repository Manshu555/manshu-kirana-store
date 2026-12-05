// Phase 3 Section 2 — Playwright verification for persistent server cart, loose items, guest cart, EN/HI, mobile & desktop.
import { test, expect } from '@playwright/test';

async function openIn(page, lng, path) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_3b_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_3b_init', '1');
    }
  }, lng);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', lng);
  await page.locator('main').waitFor();
}

for (const [lng, width] of [
  ['en', 1280],
  ['hi', 375],
]) {
  test(`server cart persists packaged + loose items across reload & login (${lng} @${width}px)`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 840 });

    const email = `e2e_cart_${lng}_${Date.now()}@example.com`;
    await openIn(page, lng, '/register');

    await page.getByLabel(lng === 'hi' ? 'पूरा नाम' : 'Full name').fill('Cart Shopper');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(email);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('CartPass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'खाता बनाएँ' : 'Create account' }).click();
    await expect(page).toHaveURL('/');

    // Add loose Pure Sugar 750 g (₹37.50)
    await page.goto('/product/loose-pure-sugar');
    const unitG = lng === 'hi' ? 'ग्राम' : 'g';
    await page.getByRole('radio', { name: new RegExp(`750\\s*${unitG}`) }).first().click();
    await expect(page.getByTestId('pdp-price')).toHaveText('₹37.50');
    await page
      .getByRole('button', { name: lng === 'hi' ? 'कार्ट में जोड़ें' : 'Add to cart', exact: true })
      .locator('visible=true')
      .first()
      .click();

    // Add packaged product (Aashirvaad Atta 1 kg = ₹66)
    await page.goto('/product/aashirvaad-shudh-chakki-atta');
    await page
      .getByRole('button', { name: lng === 'hi' ? 'कार्ट में जोड़ें' : 'Add to cart', exact: true })
      .locator('visible=true')
      .first()
      .click();

    // Reload page -> persistent server cart stays synced
    await page.reload();
    await page.waitForLoadState('networkidle');

    // Open cart drawer
    if (width < 768) {
      await page.getByRole('navigation').last().getByRole('button', { name: lng === 'hi' ? /कार्ट/ : /Cart/ }).click();
    } else {
      await page.getByRole('button', { name: lng === 'hi' ? /मेरा कार्ट|2 सामान/ : /My cart|2 items/ }).first().click();
    }

    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(lng === 'hi' ? 'खुली शुद्ध चीनी' : 'Loose Pure Sugar');
    await expect(drawer).toContainText(lng === 'hi' ? '750 ग्राम' : '750 g');
    await expect(drawer).toContainText('₹37.50');
    await expect(drawer).toContainText(lng === 'hi' ? 'आशीर्वाद शुद्ध चक्की आटा' : 'Aashirvaad Shudh Chakki Atta');
    await expect(drawer).toContainText('₹103.50'); // server subtotal 37.50 + 66

    // Check zero horizontal overflow at this viewport
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Close drawer, log out -> cart returns to guest empty state; log back in -> server cart restores
    await page.keyboard.press('Escape');
    await page.goto('/account');
    await page.getByRole('button', { name: lng === 'hi' ? 'लॉग आउट करें' : 'Log out', exact: true }).click();
    await expect(page).toHaveURL('/');

    await page.goto('/login');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(email);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('CartPass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'लॉगिन करें' : 'Log in' }).click();
    await expect(page).toHaveURL('/');

    if (width < 768) {
      await page.getByRole('navigation').last().getByRole('button', { name: lng === 'hi' ? /कार्ट/ : /Cart/ }).click();
    } else {
      await page.getByRole('button', { name: lng === 'hi' ? /मेरा कार्ट|2 सामान/ : /My cart|2 items/ }).first().click();
    }
    await expect(page.getByRole('dialog')).toContainText('₹103.50');
    expect(errors).toEqual([]);
  });
}

test('guest cart functionality remains intact without login', async ({ page }) => {
  await openIn(page, 'en', '/product/loose-pure-sugar');
  await page.getByRole('radio', { name: /500\s*g/ }).first().click();
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await page.getByRole('button', { name: /My cart|1 item/ }).first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('500 g');
  await expect(drawer).toContainText('₹25');
});
