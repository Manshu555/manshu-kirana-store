// Phase 2B — loose products, Hindi search, picture-first shopping across viewports and languages.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WIDTHS = [360, 375, 768, 1280];

async function openIn(page, lng, path) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_2b_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_2b_init', '1');
    }
  }, lng);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', lng);
  await page.locator('main').waitFor();
  await page.waitForLoadState('networkidle');
}

async function expectFits(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: page scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, input:not([type=hidden]), select, [role=button], [role=radio]')) {
      let r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[aria-hidden=true],[inert]')) continue;
      if (el.tagName === 'INPUT' && r.width <= 1 && r.height <= 1) {
        const label = el.labels?.[0];
        if (!label) continue;
        r = label.getBoundingClientRect();
      }
      if (r.height < 43.5 || r.width < 43.5) {
        out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
    }
    return out;
  });
  expect(small, `${name}: small tap targets\n${small.join('\n')}`).toEqual([]);
  const clipped = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, a[class*="min-h"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('[aria-hidden=true]')) continue;
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible') {
        out.push((el.textContent || '').trim().slice(0, 40));
      }
      if (r.right > window.innerWidth + 1 && !el.closest('.overflow-x-auto, [class*="overflow-x"], [class*="snap-x"]')) {
        out.push(`off-screen: ${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}`);
      }
    }
    return out;
  });
  expect(clipped, `${name}: clipped controls\n${clipped.join('\n')}`).toEqual([]);
}

for (const lng of ['en', 'hi']) {
  test(`loose product PDP (${lng}): presets, custom stepper, dynamic price, cart`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

    await openIn(page, lng, '/product/loose-pure-sugar');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lng === 'hi' ? 'खुली शुद्ध चीनी' : 'Loose Pure Sugar');

    // Preset 250g -> ₹12.50, 750g -> ₹37.50, 1kg -> ₹50
    const priceEl = page.getByTestId('pdp-price');
    await expect(priceEl).toHaveText('₹12.50');

    const unitG = lng === 'hi' ? 'ग्राम' : 'g';
    const unitKg = lng === 'hi' ? 'किलो' : 'kg';

    await page.getByRole('radio', { name: new RegExp(`750\\s*${unitG}`) }).first().click();
    await expect(priceEl).toHaveText('₹37.50');

    await page.getByRole('radio', { name: new RegExp(`1\\s*${unitKg}`) }).first().click();
    await expect(priceEl).toHaveText('₹50');

    // Open Other quantity stepper and step +50g -> 1.05 kg = ₹52.50
    await page.getByRole('button', { name: lng === 'hi' ? 'दूसरी मात्रा' : 'Other quantity' }).first().click();
    await page.getByRole('button', { name: lng === 'hi' ? 'एक 50 ग्राम और जोड़ें' : 'Add one more 50 g', exact: true }).click();
    await expect(priceEl).toHaveText('₹52.50');
    await expect(page.getByText(lng === 'hi' ? 'दाम और स्टॉक जाँचा गया' : 'Price & stock verified')).toBeVisible();

    await page.screenshot({ path: `e2e/screenshots/2b-loose-pdp-${lng}-1280.png` });

    // Add to cart and verify cart drawer shows loose quantity and ₹52.50
    await page.getByRole('button', { name: lng === 'hi' ? 'कार्ट में जोड़ें' : 'Add to cart' }).first().click();
    await page.getByRole('button', { name: lng === 'hi' ? /मेरा कार्ट|1 सामान/ : /My cart|1 item/ }).first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(lng === 'hi' ? '1.05 किलो' : '1.05 kg');
    await expect(drawer).toContainText('₹52.50');

    expect(errors).toEqual([]);
  });

  test(`product card loose selection & picture shopping (${lng})`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

    await openIn(page, lng, '/category/atta-rice-dal');

    // Second-level picture subcategory bar: tap Dal / दाल
    await page.getByRole('button', { name: lng === 'hi' ? 'दाल' : 'Dal', exact: true }).click();
    await expect(page).toHaveURL(/sub=dal/);
    await expect(page.getByTestId('product-card').first()).toBeVisible();

    // Select 500g on Loose Toor Dal card (₹160/kg -> ₹80)
    const toorCard = page.getByTestId('product-card').filter({ hasText: lng === 'hi' ? 'खुली तूर दाल' : 'Loose Toor Dal' }).first();
    await expect(toorCard).toBeVisible();
    await toorCard.getByRole('radio', { name: new RegExp(`500\\s*${lng === 'hi' ? 'ग्राम' : 'g'}`) }).click();
    await expect(toorCard).toContainText('₹80');

    // Toggle Picture Mode
    await page.getByRole('button', { name: lng === 'hi' ? /फ़ोटो मोड/ : /Picture mode/ }).click();
    await expect(page.evaluate(() => localStorage.getItem('mks_visual_mode'))).resolves.toBe('true');
    await page.screenshot({ path: `e2e/screenshots/2b-picture-mode-${lng}-1280.png` });

    // Check all product links on page are valid slugs
    const hrefs = await page.locator('main a[href^="/product/"]').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) {
      expect(h).toMatch(/^\/product\/[a-z0-9-]+$/);
    }

    expect(errors).toEqual([]);
  });

  test(`Hindi, transliteration and typo search (${lng})`, async ({ page }) => {
    await openIn(page, lng, '/search?q=' + encodeURIComponent('चावल'));
    await expect(page.getByTestId('product-card').first()).toBeVisible();

    await page.goto('/search?q=cheeni');
    await expect(page.getByTestId('product-card').first()).toBeVisible();

    await page.goto('/search?q=' + encodeURIComponent('बेसल'));
    await expect(page.getByRole('heading', { level: 1, name: /बेसन/ })).toBeVisible();
    await expect(page.getByTestId('product-card').first()).toBeVisible();
  });
}

for (const lng of ['en', 'hi']) {
  for (const width of WIDTHS) {
    test(`Phase 2B responsive & axe @${width}px (${lng})`, async ({ page }) => {
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize({ width, height: 840 });

      for (const [name, path] of [
        ['loose-pdp', '/product/loose-pure-sugar'],
        ['category-dal', '/category/atta-rice-dal'],
        ['hindi-search', '/search?q=' + encodeURIComponent('चावल')],
      ]) {
        await openIn(page, lng, path);
        await expectFits(page, `${name}-${lng}-${width}`);
        if (width === 360 || width === 768) {
          await page.screenshot({ path: `e2e/screenshots/2b-${name}-${lng}-${width}.png`, fullPage: true });
        }
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        const bad = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
        expect(bad, `${name} (${lng} @${width}): ${bad.map((v) => v.id).join(', ')}`).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }
}
