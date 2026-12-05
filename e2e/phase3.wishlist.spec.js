// Phase 3 Section 3 — Playwright verification for persistent server wishlist (EN/HI, desktop/mobile, auth isolation).
import { test, expect } from '@playwright/test';

async function openIn(page, lng, path) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_3c_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_3c_init', '1');
    }
  }, lng);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', lng);
  await page.locator('main').waitFor();
}

test('unauthenticated requests to /api/v1/wishlist return 401 and /account/wishlist redirects to login', async ({ page, request }) => {
  const getRes = await request.get('http://localhost:5000/api/v1/wishlist');
  expect(getRes.status()).toBe(401);

  const postRes = await request.post('http://localhost:5000/api/v1/wishlist/000000000000000000000000');
  expect(postRes.status()).toBe(401);

  await openIn(page, 'en', '/account/wishlist');
  await expect(page).toHaveURL(/\/login/);
});

for (const [lng, width] of [
  ['en', 1280],
  ['hi', 375],
]) {
  test(`server wishlist saves, persists across reload & relogin for packaged + loose products (${lng} @${width}px)`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 840 });

    const email = `e2e_wish_${lng}_${Date.now()}@example.com`;
    await openIn(page, lng, '/register');

    await page.getByLabel(lng === 'hi' ? 'पूरा नाम' : 'Full name').fill('Wishlist Shopper');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(email);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('WishPass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'खाता बनाएँ' : 'Create account' }).click();
    await expect(page).toHaveURL('/');

    // 1. Save a loose product from Product Detail Page
    await page.goto('/product/loose-pure-sugar');
    if (width < 768) {
      await page.getByRole('button', { name: lng === 'hi' ? 'पसंदीदा में जोड़ें' : 'Add to wishlist', exact: true }).click();
      await expect(
        page.getByRole('button', { name: lng === 'hi' ? 'पसंदीदा से हटाएँ' : 'Remove from wishlist', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    } else {
      await page.getByRole('button', { name: lng === 'hi' ? 'पसंद करें' : 'Save', exact: true }).click();
      await expect(
        page.getByRole('button', { name: lng === 'hi' ? 'पसंदीदा में है' : 'Saved', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    }

    // 2. Save a packaged product from ProductCard on catalog search
    await page.goto('/search?q=aashirvaad');
    const cardAddLabel = lng === 'hi'
      ? 'आशीर्वाद शुद्ध चक्की आटा को पसंदीदा में जोड़ें'
      : 'Add Aashirvaad Shudh Chakki Atta to wishlist';
    const cardBtn = page.getByRole('button', { name: cardAddLabel }).first();
    await cardBtn.click();
    await expect(
      page.getByRole('button', {
        name: lng === 'hi' ? 'आशीर्वाद शुद्ध चक्की आटा को पसंदीदा से हटाएँ' : 'Remove Aashirvaad Shudh Chakki Atta from wishlist',
      }).first(),
    ).toHaveAttribute('aria-pressed', 'true');

    // 3. Open /account -> link to /account/wishlist with count
    await page.goto('/account');
    const accountWishlistLink = page.getByRole('link', { name: lng === 'hi' ? /मेरी पसंद/ : /My wishlist/ });
    await expect(accountWishlistLink).toContainText('2');
    await accountWishlistLink.click();
    await expect(page).toHaveURL(/\/account\/wishlist/);

    const sugarName = lng === 'hi' ? 'खुली शुद्ध चीनी' : 'Loose Pure Sugar';
    const attaName = lng === 'hi' ? 'आशीर्वाद शुद्ध चक्की आटा' : 'Aashirvaad Shudh Chakki Atta';
    const sugarLink = page.getByRole('link', { name: sugarName, exact: true });
    const attaLink = page.getByRole('link', { name: attaName, exact: true });

    await expect(sugarLink).toBeVisible();
    await expect(attaLink).toBeVisible();
    await expect(
      page.getByText(
        lng === 'hi' ? 'आपके खाते में सुरक्षित है' : 'Saved to your account across devices.',
      ),
    ).toBeVisible();

    // Check zero horizontal overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // 4. Reload persists server wishlist
    await page.reload();
    await expect(sugarLink).toBeVisible();
    await expect(attaLink).toBeVisible();

    // 5. Log out -> guest /wishlist does not show logged-in user's items
    await page.goto('/account');
    await page.getByRole('button', { name: lng === 'hi' ? 'लॉग आउट करें' : 'Log out', exact: true }).click();
    await expect(page).toHaveURL('/');

    await page.goto('/wishlist');
    await expect(page.getByText(lng === 'hi' ? 'पसंदीदा सूची खाली है' : 'Your wishlist is empty')).toBeVisible();

    // 6. Log back in -> wishlist restores across sessions
    await page.goto('/login');
    await page.getByLabel(lng === 'hi' ? 'ईमेल पता' : 'Email address').fill(email);
    await page.getByLabel(lng === 'hi' ? 'पासवर्ड' : 'Password', { exact: true }).fill('WishPass123');
    await page.getByRole('button', { name: lng === 'hi' ? 'लॉगिन करें' : 'Log in' }).click();
    await expect(page).toHaveURL('/');

    await page.goto('/wishlist');
    await expect(sugarLink).toBeVisible();
    await expect(attaLink).toBeVisible();

    // 7. Remove both items from /wishlist -> empty state appears & persists across reload
    const removeSugarLabel = lng === 'hi'
      ? 'खुली शुद्ध चीनी को पसंदीदा से हटाएँ'
      : 'Remove Loose Pure Sugar from wishlist';
    await page.getByRole('button', { name: removeSugarLabel }).click();
    await expect(sugarLink).toHaveCount(0);

    await page.reload();
    await expect(sugarLink).toHaveCount(0);
    await expect(attaLink).toBeVisible();

    const removeAttaLabel = lng === 'hi'
      ? 'आशीर्वाद शुद्ध चक्की आटा को पसंदीदा से हटाएँ'
      : 'Remove Aashirvaad Shudh Chakki Atta from wishlist';
    await page.getByRole('button', { name: removeAttaLabel }).click();
    await expect(page.getByText(lng === 'hi' ? 'पसंदीदा सूची खाली है' : 'Your wishlist is empty')).toBeVisible();

    expect(errors).toEqual([]);
  });
}
