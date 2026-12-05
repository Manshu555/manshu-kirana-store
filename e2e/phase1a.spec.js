// Phase 1A — language, accessibility and visual foundation.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PDP = '/product/tata-sampann-toor-dal';
const LISTING = '/category/atta-rice-dal';
const PAGES = { home: '/', listing: LISTING, product: PDP };
// Every translated screen, checked for overflow, tap targets, missing keys and axe.
const SCREENS = {
  ...PAGES,
  categories: '/categories',
  all: '/products',
  search: '/search?q=atta',
  typo: '/search?q=atta%20aashirvad',
  noResults: '/search?q=zzqqxx',
  wishlist: '/wishlist',
  about: '/about',
  contact: '/contact',
  deliveryInfo: '/delivery-info',
  refund: '/refund-policy',
  terms: '/terms',
  privacy: '/privacy',
  login: '/login',
  checkout: '/checkout',
  notFound: '/no-such-page',
  productMissing: '/product/no-such-product',
};
const WIDTHS = [360, 375, 768, 1280];

/** Opens a page with a stored language so the first-visit sheet stays closed. */
async function openIn(page, lng, path) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_init', '1');
    }
  }, lng);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', lng);
  await page.locator('main').waitFor();
  await page.waitForLoadState('networkidle');
}

/** Fails on sideways scroll or any visible control smaller than 44×44 CSS px. */
async function expectFits(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: page scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, input:not([type=hidden]), select, [role=button], [role=radio]')) {
      let r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[aria-hidden=true],[inert]')) continue;
      // A visually hidden native input (custom checkbox) is tapped through its label: measure that.
      if (el.tagName === 'INPUT' && r.width <= 1 && r.height <= 1) {
        const label = el.labels?.[0];
        if (!label) { out.push(`input "${el.name || el.type}" is hidden with no label to tap`); continue; }
        r = label.getBoundingClientRect();
      }
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small, `${name}: small tap targets\n${small.join('\n')}`).toEqual([]);
  // A control whose own text is cut off (overflowing its box) is clipped.
  const clipped = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, a[class*="min-h"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('[aria-hidden=true]')) continue;
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible') out.push((el.textContent || '').trim().slice(0, 40));
      if (r.right > window.innerWidth + 1 && !el.closest('.overflow-x-auto, [class*="overflow-x"], [class*="snap-x"]')) out.push(`off-screen: ${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}`);
    }
    return out;
  });
  expect(clipped, `${name}: clipped controls\n${clipped.join('\n')}`).toEqual([]);
}

test.describe('language', () => {
  test('first visit asks for a language; choice survives reload; switcher flips back', async ({ page }) => {
    const missing = [];
    page.on('console', (m) => m.text().includes('[i18n] missing') && missing.push(m.text()));

    await page.goto('/');
    const sheet = page.getByRole('dialog', { name: /Choose language/ });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'हिंदी' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(page.getByRole('heading', { name: 'आज क्या चाहिए?' })).toBeVisible();

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('mks_lang'))).toBe('hi');

    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: 'What do you need today?' })).toBeVisible();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(missing, missing.join('\n')).toEqual([]);
  });

  test('product page shows Hindi product data', async ({ page }) => {
    await openIn(page, 'hi', PDP);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('टाटा संपन्न तूर दाल');
    await expect(page.getByText('इस सामान के बारे में')).toBeVisible();
    await expect(page).toHaveTitle(/मनशु किराना स्टोर/);
  });

  test('cards link to real product pages', async ({ page }) => {
    await openIn(page, 'en', LISTING);
    const href = await page.locator('main a[href^="/product/"]').first().getAttribute('href');
    expect(href).toMatch(/^\/product\/[a-z0-9-]+/);
    expect(href).not.toContain('undefined');
  });
});

test.describe('text size', () => {
  test('large text persists and scales the root font', async ({ page }) => {
    await openIn(page, 'en', '/');
    const before = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    await page.getByRole('button', { name: /Text size/ }).first().click();
    await page.getByRole('group', { name: /Text size/ }).getByRole('button').last().click();
    await page.reload();
    const after = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    expect(after).toBeGreaterThan(before * 1.2);
    expect(await page.evaluate(() => localStorage.getItem('mks_text_size'))).toBe('larger');
  });

  test('largest text in Hindi at 360px still fits', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(() => localStorage.setItem('mks_text_size', 'larger'));
    for (const [name, path] of Object.entries(PAGES)) {
      await openIn(page, 'hi', path);
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('20.8px');
      await page.screenshot({ path: `e2e/screenshots/1a-${name}-hi-360-larger.png`, fullPage: true });
      await expectFits(page, `${name} (larger text)`);
    }
  });
});

for (const lng of ['en', 'hi']) {
  for (const width of WIDTHS) {
    test(`layout ${lng} @${width}px: no sideways scroll, big tap targets, picture tiles`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, path] of Object.entries(PAGES)) {
        await openIn(page, lng, path);
        await page.screenshot({ path: `e2e/screenshots/1a-${name}-${lng}-${width}.png`, fullPage: true });

        await expectFits(page, name);

        if (name === 'home') {
          const tiles = page.getByTestId('category-tile');
          expect(await tiles.count()).toBeGreaterThanOrEqual(8);
          const box = await tiles.first().boundingBox();
          expect(box.height).toBeGreaterThanOrEqual(140);
          expect(box.width).toBeGreaterThanOrEqual(140);
        }
      }
    });
  }
}

for (const lng of ['en', 'hi']) {
  // One test per screen: each gets its own time budget, and a failure names the screen.
  for (const [name, path] of Object.entries(SCREENS)) {
    test(`screen ${name} in ${lng}: translated, fits 360px, axe clean`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      const missing = [];
      page.on('console', (m) => m.text().includes('[i18n] missing') && missing.push(m.text()));
      await openIn(page, lng, path);
      await page.screenshot({ path: `e2e/screenshots/1a-screen-${name}-${lng}-360.png`, fullPage: true });
      await expectFits(page, name);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const failures = violations
        .filter((x) => ['serious', 'critical'].includes(x.impact))
        .map((v) => `${name}: ${v.id} — ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
      expect(failures, failures.join('\n')).toEqual([]);
      expect(missing, missing.join('\n')).toEqual([]);
    });
  }

  test(`cart drawer in ${lng}: add, open, fits, axe clean`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await openIn(page, lng, PDP);
    await page.getByRole('button', { name: lng === 'hi' ? /कार्ट में जोड़ें/ : /Add to cart/ }).last().click();
    await page.getByRole('navigation').last().getByRole('button', { name: lng === 'hi' ? /कार्ट/ : /Cart/ }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    // Let the slide-in animation finish before measuring positions.
    await drawer.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((x) => x.finished)));
    await page.waitForTimeout(50);
    await expect(drawer).toContainText(lng === 'hi' ? 'टाटा संपन्न तूर दाल' : 'Tata Sampann Toor Dal');
    await page.screenshot({ path: `e2e/screenshots/1a-cart-${lng}-375.png` });
    await expectFits(page, 'cart drawer');
    const { violations } = await new AxeBuilder({ page }).include('[role=dialog]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const bad = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}

for (const lng of ['en', 'hi']) {
  for (const [name, path] of Object.entries(PAGES)) {
    test(`axe ${lng} ${name}: no serious or critical violations`, async ({ page }) => {
      await openIn(page, lng, path);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const bad = violations.filter((v) => ['serious', 'critical'].includes(v.impact));
      const report = bad.map((v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' — ' + (n.failureSummary || '').split('\n')[1]).join('\n    ')}`);
      expect(bad, report.join('\n')).toEqual([]);
    });
  }
}
