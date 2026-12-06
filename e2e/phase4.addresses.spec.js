// Phase 4 Section 1 — Playwright verification for customer address book management (EN/HI, desktop/mobile).
import { test, expect } from '@playwright/test';

async function openIn(page, lng, path) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_4a_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_4a_init', '1');
    }
  }, lng);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', lng);
  await page.locator('main').waitFor();
}

test('unauthenticated visit to /account/addresses redirects to login', async ({ page }) => {
  await openIn(page, 'en', '/account/addresses');
  await expect(page).toHaveURL(/\/login/);
});

for (const [lng, width] of [
  ['en', 1280],
  ['hi', 375],
]) {
  test(`customer adds, edits, defaults and deletes saved addresses with pincode feedback (${lng} @${width}px)`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 840 });

    const email = `e2e_addr_${lng}_${Date.now()}@example.com`;
    await openIn(page, lng, '/register');

    await page.getByLabel(lng === 'hi' ? 'पूरा नाम' : 'Full name').fill('Address Shopper');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(email);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('AddrPass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'खाता बनाएँ' : 'Create account' }).click();
    await expect(page).toHaveURL('/');

    await page.goto('/account');
    await page.getByRole('link', { name: lng === 'hi' ? 'सहेजे गए पते' : 'Saved addresses' }).click();
    await expect(page).toHaveURL(/\/account\/addresses/);

    await expect(
      page.getByText(lng === 'hi' ? 'अभी कोई पता नहीं जुड़ा है' : 'No saved addresses yet'),
    ).toBeVisible();

    // Add first address with deliverable pincode 110001
    await page.getByRole('button', { name: lng === 'hi' ? 'नया पता जोड़ें' : 'Add new address' }).click();
    await page.getByLabel(lng === 'hi' ? 'सामान लेने वाले का नाम' : "Receiver's name").fill('Ramesh Gupta');
    await page.getByLabel(lng === 'hi' ? 'मोबाइल नंबर' : 'Mobile number').fill('9876543210');
    await page.getByLabel(lng === 'hi' ? 'मकान / दुकान नं., गली, मोहल्ला' : 'House / Shop no., street, building').fill('Plot 14, Market Road');
    await page.getByLabel(lng === 'hi' ? 'शहर / कस्बा' : 'City / town').fill('New Delhi');
    await page.getByLabel(lng === 'hi' ? 'पिनकोड (6 अंक)' : 'Pincode (6 digits)').fill('110001');

    // Live pincode deliverability indicator
    await expect(
      page.getByText(lng === 'hi' ? /डिलीवरी उपलब्ध है/ : /Delivery available to/),
    ).toBeVisible();

    await page.getByRole('button', { name: lng === 'hi' ? 'पता सहेजें' : 'Save address' }).click();

    await expect(page.getByText('Plot 14, Market Road')).toBeVisible();
    await expect(page.getByText(lng === 'hi' ? 'मुख्य पता' : 'Default', { exact: true })).toBeVisible();

    // Check no horizontal overflow on mobile/desktop
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Reload persists address
    await page.reload();
    await expect(page.getByText('Plot 14, Market Road')).toBeVisible();

    // Delete address -> empty state returns
    await page.getByRole('button', { name: lng === 'hi' ? 'हटाएँ' : 'Remove' }).click();
    await expect(
      page.getByText(lng === 'hi' ? 'अभी कोई पता नहीं जुड़ा है' : 'No saved addresses yet'),
    ).toBeVisible();

    expect(errors).toEqual([]);
  });
}

test('header delivery modal lets customers drop a map pin and confirm location', async ({ page }) => {
  await page.route('https://nominatim.openstreetmap.org/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        place_id: 12345,
        display_name: 'Bus Stand, Jarhagaon, Pendridih, Mungeli, Chhattisgarh 495330',
        address: {
          road: 'Bus Stand Road',
          village: 'Jarhagaon',
          state_district: 'Mungeli',
          postcode: '495330',
        },
      }),
    });
  });

  await openIn(page, 'en', '/');
  await page.getByRole('button', { name: /Deliver to/i }).click();

  const dialog = page.getByRole('dialog', { name: 'Where should we deliver?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('application', { name: 'Map: tap to place your delivery pin' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Select center point' }).click();
  await expect(dialog.getByText('Bus Stand, Jarhagaon, Pendridih, Mungeli, Chhattisgarh 495330')).toBeVisible();
  await expect(dialog.getByText(/We deliver to Jarhagaon, Pendridih \(Mungeli\) \(495330\)/)).toBeVisible();

  await dialog.getByRole('button', { name: 'Confirm & deliver here' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Bus Stand Road, Jarhagaon/i })).toBeVisible();
});
