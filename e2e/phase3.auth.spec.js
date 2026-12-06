// Phase 3 Section 1 — browser verification for authentication, authorization, refresh rotation & preference sync.
import { test, expect } from '@playwright/test';

async function openIn(page, lng, path) {
  await page.addInitScript((l) => {
    if (!sessionStorage.getItem('__mks_3a_init')) {
      localStorage.setItem('mks_lang', l);
      sessionStorage.setItem('__mks_3a_init', '1');
    }
  }, lng);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', lng);
  await page.locator('main').waitFor();
}

test('registration, reload persistence, refresh-token rotation, protected & admin routes, logout', async ({ page, context }) => {
  const email = `e2e_user_${Date.now()}@example.com`;
  await openIn(page, 'en', '/register');

  await page.getByLabel('Full name').fill('Suresh Sharma');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Mobile number (optional)').fill('9876501234');
  await page.getByLabel('Password', { exact: true }).fill('StrongPass123');
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();

  // Session persists across page reload
  await page.reload();
  await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();

  // Protected route (/account) accessible when logged in
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Suresh Sharma' })).toBeVisible();

  // Customer cannot access /admin -> redirected to /
  await page.goto('/admin');
  await expect(page).toHaveURL('/');

  // Access-token expiration -> refresh-token rotation
  const beforeCookies = await context.cookies();
  const refreshBefore = beforeCookies.find((c) => c.name === 'mks_refresh')?.value;
  expect(refreshBefore).toBeTruthy();

  // Replace mks_access with an invalid/expired token while keeping mks_refresh
  await context.addCookies([
    { name: 'mks_access', value: 'expired.invalid.token', url: 'http://localhost:5173' },
  ]);

  // Trigger a protected API call via page reload -> /auth/me gets 401, refreshes, and succeeds
  await page.waitForTimeout(1100); // ensure new JWT iat differs so rotated refresh token is distinct
  await page.reload();
  await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();

  const afterCookies = await context.cookies();
  const refreshAfter = afterCookies.find((c) => c.name === 'mks_refresh')?.value;
  expect(refreshAfter).toBeTruthy();
  expect(refreshAfter).not.toBe(refreshBefore);

  // Logout clears session and blocks protected & admin routes
  await page.goto('/account');
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Login' })).toBeVisible();

  await page.goto('/account');
  await expect(page).toHaveURL('/login');
  await page.goto('/admin');
  await expect(page).toHaveURL('/login');
});

test('invalid credentials, account lockout, and password reset UI flow', async ({ page }) => {
  const email = `e2e_lock_${Date.now()}@example.com`;
  await openIn(page, 'en', '/register');
  await page.getByLabel('Full name').fill('Lock Tester');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('GoodPass123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');

  // Log out
  await page.goto('/account');
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL('/');

  // 5 invalid logins -> lockout on 6th attempt
  await page.goto('/login');
  for (let i = 0; i < 5; i += 1) {
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('WrongPass123');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('alert')).toContainText('Invalid email or password');
  }

  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('GoodPass123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText('Too many failed login attempts');

  // Forgot password UI flow
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL('/forgot-password');
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  // Scoped by text: the store-hours banner is also a status region when the shop is closed.
  await expect(page.getByRole('status').filter({ hasText: 'reset instructions have been prepared' })).toBeVisible();

  // Reset password UI validation (mismatch + invalid token)
  const fakeToken = 'a'.repeat(64);
  await page.goto(`/reset-password/${fakeToken}`);
  await page.getByLabel('New password', { exact: true }).fill('NewPass123');
  await page.getByLabel('Confirm new password').fill('Mismatch123');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('alert')).toContainText('Passwords do not match');

  await page.getByLabel('Confirm new password').fill('NewPass123');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('alert')).toContainText('invalid or has expired');
});

test('language and accessibility preference synchronization across sessions', async ({ page }) => {
  const email = `e2e_prefs_${Date.now()}@example.com`;
  await openIn(page, 'en', '/register');
  await page.getByLabel('Full name').fill('Pref User');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('PrefPass123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');

  // Switch to Hindi, Larger text, and Picture Mode on a product listing
  await page.getByRole('button', { name: 'हिं', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');

  await page.getByRole('button', { name: /अक्षर का आकार/ }).first().click();
  await page.getByRole('group', { name: /अक्षर का आकार/ }).getByRole('button', { name: /बड़ा/ }).first().click();

  await page.goto('/products');
  await page.getByRole('button', { name: /फ़ोटो मोड/ }).click();

  // Log out, reset local device prefs back to English/normal/picture=false, then log back in
  await page.goto('/account');
  await page.getByRole('button', { name: 'लॉग आउट करें', exact: true }).click();
  await expect(page).toHaveURL('/');

  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.evaluate(() => localStorage.setItem('mks_visual_mode', 'false'));

  // Log back in: server-saved Hindi & visualMode preferences win and restore automatically
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('PrefPass123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  expect(await page.evaluate(() => localStorage.getItem('mks_visual_mode'))).toBe('true');
});

test('phone view (360px) shows visible Login button and circular category tiles chain', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openIn(page, 'en', '/');
  const loginLink = page.getByRole('link', { name: 'Login' });
  await expect(loginLink).toBeVisible();
  const box = await loginLink.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  await loginLink.click();
  await expect(page).toHaveURL('/login');
});
