// Phase 3 Section 4 — Playwright verification for guest-to-account cart merging, undo, bilingual EN/HI, desktop/mobile & account isolation.
import { test, expect } from '@playwright/test';

async function openIn(page, lng, path) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_3d_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_3d_init', '1');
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
  test(`guest cart merges additively into account cart with summary, undo & account isolation (${lng} @${width}px)`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 840 });

    const emailA = `e2e_merge_a_${lng}_${Date.now()}@example.com`;
    const emailB = `e2e_merge_b_${lng}_${Date.now()}@example.com`;

    // 1. Seed account A with saved server cart (Sugar 750 g)
    await openIn(page, lng, '/register');
    await page.getByLabel(lng === 'hi' ? 'पूरा नाम' : 'Full name').fill('Merge User A');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(emailA);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('MergePass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'खाता बनाएँ' : 'Create account' }).click();
    await expect(page).toHaveURL('/');

    await page.goto('/product/loose-pure-sugar');
    const unitG = lng === 'hi' ? 'ग्राम' : 'g';
    await page.getByRole('radio', { name: new RegExp(`750\\s*${unitG}`) }).first().click();
    await page
      .getByRole('button', { name: lng === 'hi' ? 'कार्ट में जोड़ें' : 'Add to cart', exact: true })
      .locator('visible=true')
      .first()
      .click();
    // Scoped by text: the store-hours banner is also a status region when the shop is closed.
    await expect(page.getByRole('status').filter({ hasText: lng === 'hi' ? 'कार्ट में जुड़ गया' : 'added to cart' })).toBeVisible();

    // Log out cleanly
    await page.goto('/account');
    await page.getByRole('button', { name: lng === 'hi' ? 'लॉग आउट करें' : 'Log out', exact: true }).click();
    await expect(page).toHaveURL('/');

    // 2. As guest, add Sugar 500 g + Packaged Atta 1 kg to localStorage cart
    await page.goto('/product/loose-pure-sugar');
    await page.getByRole('radio', { name: new RegExp(`500\\s*${unitG}`) }).first().click();
    await page
      .getByRole('button', { name: lng === 'hi' ? 'कार्ट में जोड़ें' : 'Add to cart', exact: true })
      .locator('visible=true')
      .first()
      .click();

    await page.goto('/product/aashirvaad-shudh-chakki-atta');
    await page
      .getByRole('button', { name: lng === 'hi' ? 'कार्ट में जोड़ें' : 'Add to cart', exact: true })
      .locator('visible=true')
      .first()
      .click();

    // 3. Log in as User A -> automatic merge opens CartDrawer with summary & additive loose qty (750 g + 500 g = 1.25 kg)
    await page.goto('/login');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(emailA);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('MergePass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'लॉगिन करें' : 'Log in' }).click();
    await expect(page).toHaveURL('/');

    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible({ timeout: 10000 });

    const mergeCard = page.getByTestId('cart-merge-summary');
    await expect(mergeCard).toBeVisible();
    await expect(mergeCard).toContainText(
      lng === 'hi' ? 'इस फ़ोन के सामान और आपका सहेजा हुआ कार्ट मिला दिया गया' : 'We combined the items from this phone with your saved cart',
    );
    await expect(drawer).toContainText(lng === 'hi' ? '1.25 किलो' : '1.25 kg');
    await expect(drawer).toContainText('₹62.50');
    await expect(drawer).toContainText(lng === 'hi' ? 'आशीर्वाद शुद्ध चक्की आटा' : 'Aashirvaad Shudh Chakki Atta');

    // No horizontal overflow at this viewport
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // 4. Undo merge ("Use only saved cart") -> restores original 750 g Sugar only
    await mergeCard
      .getByRole('button', { name: lng === 'hi' ? 'सिर्फ़ सहेजा कार्ट रखें' : 'Use only saved cart' })
      .click();
    await expect(mergeCard).toHaveCount(0);
    await expect(drawer).toContainText(lng === 'hi' ? '750 ग्राम' : '750 g');
    await expect(drawer).not.toContainText(lng === 'hi' ? 'आशीर्वाद शुद्ध चक्की आटा' : 'Aashirvaad Shudh Chakki Atta');

    // Reload confirms revert persisted on server
    await page.reload();
    await page.waitForLoadState('networkidle');
    if (width < 768) {
      await page.getByRole('navigation').last().getByRole('button', { name: lng === 'hi' ? /कार्ट/ : /Cart/ }).click();
    } else {
      await page.getByRole('button', { name: lng === 'hi' ? /मेरा कार्ट|1 सामान/ : /My cart|1 item/ }).first().click();
    }
    await expect(page.getByRole('dialog')).toContainText(lng === 'hi' ? '750 ग्राम' : '750 g');

    // 5. Log out & switch to User B -> User B's cart is completely clean
    await page.keyboard.press('Escape');
    await page.goto('/account');
    await page.getByRole('button', { name: lng === 'hi' ? 'लॉग आउट करें' : 'Log out', exact: true }).click();
    await expect(page).toHaveURL('/');

    await page.goto('/register');
    await page.getByLabel(lng === 'hi' ? 'पूरा नाम' : 'Full name').fill('Merge User B');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(emailB);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('MergePass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'खाता बनाएँ' : 'Create account' }).click();
    await expect(page).toHaveURL('/');

    if (width < 768) {
      await page.getByRole('navigation').last().getByRole('button', { name: lng === 'hi' ? /कार्ट/ : /Cart/ }).click();
    } else {
      await page.getByRole('button', { name: lng === 'hi' ? /मेरा कार्ट|कार्ट/ : /My cart|Cart/ }).first().click();
    }
    await expect(page.getByRole('dialog')).toContainText(
      lng === 'hi' ? 'आपका कार्ट खाली है' : 'Your cart is empty',
    );
    expect(errors).toEqual([]);
  });
}
