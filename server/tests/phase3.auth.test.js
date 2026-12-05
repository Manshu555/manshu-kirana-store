import crypto from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { User } from '../src/models/User.js';
import { adminOnly, protect } from '../src/middleware/auth.js';

let app;

beforeAll(async () => {
  app = await setupTestApp();
});

afterAll(teardown);

describe('auth: register, login, cookies & lockout', () => {
  it('registers a customer, hashes password, ignores role escalation and sets httpOnly cookies', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Ramesh Kumar',
        email: 'Ramesh@Example.com',
        phone: '9876543210',
        password: 'StrongPassword123',
        role: 'admin',
        preferences: { language: 'hi', visualMode: true },
      })
      .expect(201);

    const { user } = res.body.data;
    expect(user).toMatchObject({
      name: 'Ramesh Kumar',
      email: 'ramesh@example.com',
      phone: '9876543210',
      role: 'customer',
      preferences: { language: 'hi', visualMode: true },
    });
    expect(user).not.toHaveProperty('password');
    expect(user).not.toHaveProperty('refreshTokenVersion');

    const cookies = res.headers['set-cookie'] || [];
    expect(cookies.some((c) => c.startsWith('mks_access=') && /HttpOnly/i.test(c) && /SameSite=Lax/i.test(c))).toBe(true);
    expect(cookies.some((c) => c.startsWith('mks_refresh=') && /HttpOnly/i.test(c) && /Path=\/api\/v1\/auth/i.test(c))).toBe(true);
  });

  it('rejects duplicate email or phone and invalid phone formats', async () => {
    const dupEmail = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Other User', email: 'ramesh@example.com', password: 'StrongPassword123' })
      .expect(409);
    expect(dupEmail.body.code).toBe('EMAIL_TAKEN');

    const dupPhone = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Other User', email: 'other@example.com', phone: '9876543210', password: 'StrongPassword123' })
      .expect(409);
    expect(dupPhone.body.code).toBe('PHONE_TAKEN');

    await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Bad Phone', email: 'badphone@example.com', phone: '12345', password: 'StrongPassword123' })
      .expect(400);
  });

  it('returns generic 401 on wrong password or unknown email and locks account after 5 failures', async () => {
    const unknown = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: 'StrongPassword123' })
      .expect(401);
    expect(unknown.body.code).toBe('INVALID_CREDENTIALS');

    await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Lock Test', email: 'lock@example.com', password: 'CorrectPassword123' })
      .expect(201);

    for (let i = 0; i < 5; i += 1) {
      const fail = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'lock@example.com', password: 'WrongPassword!' })
        .expect(401);
      expect(fail.body.code).toBe('INVALID_CREDENTIALS');
    }

    // 6th attempt even with the right password is locked
    const locked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'lock@example.com', password: 'CorrectPassword123' })
      .expect(429);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
    expect(locked.body.params.minutes).toBeGreaterThanOrEqual(1);
  });
});

describe('auth: refresh, logout-all, password reset & preferences', () => {
  it('supports /auth/me, /auth/refresh, /users/me/preferences and logout-all revocation', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/v1/auth/register')
      .send({ name: 'Session User', email: 'session@example.com', password: 'Password1234' })
      .expect(201);

    const me1 = await agent.get('/api/v1/auth/me').expect(200);
    expect(me1.body.data.user.email).toBe('session@example.com');

    // Update preferences
    const pref = await agent
      .patch('/api/v1/users/me/preferences')
      .send({ language: 'hi', largeText: true, visualMode: true })
      .expect(200);
    expect(pref.body.data.user.preferences).toMatchObject({ language: 'hi', largeText: true, visualMode: true });

    // Refresh works with refresh cookie
    const refreshed = await agent.post('/api/v1/auth/refresh').expect(200);
    expect(refreshed.body.data.user.preferences.language).toBe('hi');

    // Save old cookies from another session before logout-all
    const secondAgent = request.agent(app);
    await secondAgent
      .post('/api/v1/auth/login')
      .send({ email: 'session@example.com', password: 'Password1234' })
      .expect(200);

    // Logout all devices on first agent bumps refreshTokenVersion
    await agent.post('/api/v1/auth/logout').send({ allDevices: true }).expect(200);

    // Second agent's access & refresh tokens are now revoked
    await secondAgent.get('/api/v1/auth/me').expect(401);
    await secondAgent.post('/api/v1/auth/refresh').expect(401);
  });

  it('implements single-use 15-min password reset without leaking token in responses', async () => {
    await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Reset User', email: 'reset@example.com', password: 'OldPassword123' })
      .expect(201);

    // Generic response for both existing and unknown email
    const f1 = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'reset@example.com' }).expect(200);
    const f2 = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'missing@example.com' }).expect(200);
    expect(f1.body.data).toEqual(f2.body.data);

    // Verify stored token is hashed, not plaintext
    const userDoc = await User.findOne({ email: 'reset@example.com' }).select('+resetPasswordTokenHash +resetPasswordExpires');
    expect(userDoc.resetPasswordTokenHash).toMatch(/^[a-f0-9]{64}$/);

    // Simulate delivering a known raw token (stored as SHA-256 hash)
    const rawToken = crypto.randomBytes(32).toString('hex');
    userDoc.resetPasswordTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    userDoc.resetPasswordExpires = new Date(Date.now() + 10 * 60 * 1000);
    await userDoc.save({ validateBeforeSave: false });

    await request(app)
      .post(`/api/v1/auth/reset-password/${rawToken}`)
      .send({ password: 'NewPassword456' })
      .expect(200);

    // Reusing the same token must fail
    const reuse = await request(app)
      .post(`/api/v1/auth/reset-password/${rawToken}`)
      .send({ password: 'AnotherPassword789' })
      .expect(400);
    expect(reuse.body.code).toBe('RESET_TOKEN_INVALID');

    // Old password fails; new password succeeds
    await request(app).post('/api/v1/auth/login').send({ email: 'reset@example.com', password: 'OldPassword123' }).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: 'reset@example.com', password: 'NewPassword456' }).expect(200);
  });

  it('rejects unauthenticated requests (401), non-admin access (403) and untrusted Origins', async () => {
    await request(app).get('/api/v1/auth/me').expect(401);
    await request(app).patch('/api/v1/users/me/preferences').send({ language: 'hi' }).expect(401);

    await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ email: 'reset@example.com', password: 'NewPassword456' })
      .expect(403);

    // Verify protect + adminOnly middleware directly
    const adminApp = express();
    adminApp.use(cookieParser());
    adminApp.get('/admin-test', protect, adminOnly, (_req, res) => res.json({ ok: true }));

    await request(adminApp).get('/admin-test').expect(401);

    const custAgent = request.agent(app);
    await custAgent
      .post('/api/v1/auth/login')
      .send({ email: 'reset@example.com', password: 'NewPassword456' })
      .expect(200);
    const custCookies = (await custAgent.get('/api/v1/auth/me')).request.cookies;
    await request(adminApp).get('/admin-test').set('Cookie', custCookies).expect(403);

    // Promote user to admin and re-login
    await User.updateOne({ email: 'reset@example.com' }, { $set: { role: 'admin' } });
    const adminAgent = request.agent(app);
    await adminAgent
      .post('/api/v1/auth/login')
      .send({ email: 'reset@example.com', password: 'NewPassword456' })
      .expect(200);
    const adminCookies = (await adminAgent.get('/api/v1/auth/me')).request.cookies;
    await request(adminApp).get('/admin-test').set('Cookie', adminCookies).expect(200);
  });
});
