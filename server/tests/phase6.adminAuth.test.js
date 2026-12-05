// Phase 6.0 — admin security boundary (ARCHITECTURE.md §15, §16 "admin authorization enumerates every
// /admin route"). The route list is discovered from the live Express app, so a new admin route that forgets
// the guard fails here without anyone having to remember to add it to a list.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin, registerAgent } from './phase5.helpers.js';
import { User } from '../src/models/User.js';
import { AdminAccountError, ensureAdminAccount } from '../src/services/adminAccount.service.js';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_ID = '0123456789abcdef01234567';

/** Every route in the app as { method, path }, walking nested routers through their mount paths. */
function listRoutes(app) {
  const out = [];
  const join2 = (a, b) => `${a}/${b}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        for (const p of paths) {
          if (typeof p !== 'string') throw new Error(`Route with non-string path under ${prefix}: extend the walker`);
          for (const method of Object.keys(layer.route.methods)) out.push({ method, path: join2(prefix, p) });
        }
      } else if (layer.handle?.stack) {
        if (typeof layer.rawPath !== 'string') throw new Error(`Router mounted with non-string path under ${prefix}`);
        walk(layer.handle.stack, layer.rawPath === '/' ? prefix : join2(prefix, layer.rawPath));
      }
    }
  };
  walk(app.router.stack, '');
  return out;
}

const concrete = (path) => path.replace(/:[A-Za-z_]+/g, FAKE_ID);
const send = (agent, { method, path }) => agent[method](concrete(path)).set('Origin', ORIGIN).send({});

let app;
let adminRoutes;
let customer;
let admin;

beforeAll(async () => {
  app = await setupTestApp();
  adminRoutes = listRoutes(app).filter((r) => r.path.startsWith('/api/v1/admin'));
  customer = await registerAgent(app, 'cust');
  admin = await registerAdmin(app);
});
afterAll(teardown);

describe('admin route discovery', () => {
  it('finds the known admin routes (guards against a walker that silently finds nothing)', () => {
    const keys = adminRoutes.map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(keys).toEqual(
      expect.arrayContaining([
        'GET /api/v1/admin/stats',
        'POST /api/v1/admin/inventory/adjust',
        'GET /api/v1/admin/inventory/movements',
        'GET /api/v1/admin/inventory/low-stock',
        'GET /api/v1/admin/inventory/verify',
      ]),
    );
    // Non-admin routes are not swept in by mistake
    expect(keys.every((k) => k.includes('/api/v1/admin/'))).toBe(true);
  });
});

describe('every /admin route', () => {
  it('answers 401 without a session', async () => {
    const wrong = [];
    for (const r of adminRoutes) {
      const res = await send(request(app), r);
      if (res.status !== 401) wrong.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('answers 401 with a forged or expired-looking cookie', async () => {
    const wrong = [];
    for (const r of adminRoutes) {
      const res = await send(request(app), r).set('Cookie', 'mks_access=not-a-real-token');
      if (res.status !== 401) wrong.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('answers 403 for a signed-in customer', async () => {
    const wrong = [];
    for (const r of adminRoutes) {
      const res = await send(customer.agent, r);
      if (res.status !== 403) wrong.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('lets an admin through the guard (no 401/403)', async () => {
    const wrong = [];
    for (const r of adminRoutes) {
      const res = await send(admin.agent, r);
      if (res.status === 401 || res.status === 403) wrong.push(`${r.method.toUpperCase()} ${r.path} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('unknown admin paths answer 401/403, not 404, so they reveal nothing', async () => {
    expect((await request(app).get('/api/v1/admin/no-such-thing')).status).toBe(401);
    expect((await customer.agent.get('/api/v1/admin/no-such-thing')).status).toBe(403);
    expect((await request(app).delete('/api/v1/admin/inventory/whatever')).status).toBe(401);
  });

  it('sends Cache-Control: no-store on admin responses', async () => {
    const res = await admin.agent.get('/api/v1/admin/stats');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('the server decides the role on every request, not the client', () => {
  it('an admin demoted to customer is refused on the next request with the same session', async () => {
    const a = await registerAdmin(app);
    expect((await a.agent.get('/api/v1/admin/stats')).status).toBe(200);
    await User.updateOne({ _id: a.userId }, { $set: { role: 'customer' } });
    expect((await a.agent.get('/api/v1/admin/stats')).status).toBe(403);
  });

  it('a deactivated admin is signed out (401)', async () => {
    const a = await registerAdmin(app);
    await User.updateOne({ _id: a.userId }, { $set: { isActive: false } });
    expect((await a.agent.get('/api/v1/admin/stats')).status).toBe(401);
  });

  it('an admin whose sessions were revoked (token version bumped) gets 401', async () => {
    const a = await registerAdmin(app);
    await User.updateOne({ _id: a.userId }, { $inc: { refreshTokenVersion: 1 } });
    expect((await a.agent.get('/api/v1/admin/stats')).status).toBe(401);
  });

  it('a role sent by the client in a request body cannot grant admin', async () => {
    const agent = request.agent(app);
    const email = `sneaky.${process.pid}@example.com`;
    await agent
      .post('/api/v1/auth/register')
      .set('Origin', ORIGIN)
      .send({ name: 'Sneaky Tester', email, password: 'Secret#1234', role: 'admin', isAdmin: true });
    await agent.patch('/api/v1/users/me/preferences').set('Origin', ORIGIN).send({ language: 'hi', role: 'admin' });
    const user = await User.findOne({ email }).lean();
    expect(user).not.toBeNull();
    expect(user.role).toBe('customer');
    expect((await agent.get('/api/v1/admin/stats')).status).toBe(403);
  });
});

describe('ensureAdminAccount (create-admin script core)', () => {
  const pw = 'Correct-horse-42';

  it('creates an admin with a hashed password and never returns the password', async () => {
    const r = await ensureAdminAccount({ email: 'Owner@Example.com', password: pw });
    expect(r).toEqual({ action: 'created', userId: expect.any(String), email: 'owner@example.com' });
    expect(JSON.stringify(r)).not.toContain(pw);
    const u = await User.findOne({ email: 'owner@example.com' }).select('+password').lean();
    expect(u.role).toBe('admin');
    expect(u.password).not.toBe(pw);
    expect(u.password).toMatch(/^\$2[aby]\$/);
    const login = await request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'owner@example.com', password: pw });
    expect(login.status).toBe(200);
  });

  it('running again changes nothing (no silent password reset)', async () => {
    const before = await User.findOne({ email: 'owner@example.com' }).select('+password').lean();
    const r = await ensureAdminAccount({ email: 'owner@example.com', password: 'Another-pass-99' });
    expect(r.action).toBe('unchanged');
    const after = await User.findOne({ email: 'owner@example.com' }).select('+password').lean();
    expect(after.password).toBe(before.password);
  });

  it('resetPassword replaces the password and revokes existing sessions', async () => {
    const before = await User.findOne({ email: 'owner@example.com' }).lean();
    const r = await ensureAdminAccount({ email: 'owner@example.com', password: 'Another-pass-99' }, { resetPassword: true });
    expect(r.action).toBe('password_reset');
    const after = await User.findOne({ email: 'owner@example.com' }).lean();
    expect(after.refreshTokenVersion).toBe(before.refreshTokenVersion + 1);
  });

  it('refuses to turn an existing customer into an admin unless promote is given', async () => {
    const c = await registerAgent(app, 'shopper');
    await expect(ensureAdminAccount({ email: c.email, password: pw })).rejects.toMatchObject({ code: 'CUSTOMER_EXISTS' });
    expect((await User.findById(c.userId).lean()).role).toBe('customer');
    const r = await ensureAdminAccount({ email: c.email, password: pw }, { promote: true });
    expect(r.action).toBe('promoted');
    const u = await User.findById(c.userId).lean();
    expect(u.role).toBe('admin');
    // the old customer session must sign in again
    expect((await c.agent.get('/api/v1/admin/stats')).status).toBe(401);
  });

  it.each([
    ['short', 'Ab1'],
    ['letters only', 'onlylettersherexx'],
    ['digits only', '123456789012345'],
  ])('rejects a weak password (%s)', async (_label, password) => {
    await expect(ensureAdminAccount({ email: 'weak@example.com', password })).rejects.toBeInstanceOf(AdminAccountError);
    expect(await User.countDocuments({ email: 'weak@example.com' })).toBe(0);
  });

  it('rejects an invalid email', async () => {
    await expect(ensureAdminAccount({ email: 'not-an-email', password: pw })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('create-admin script and dev admin settings', () => {
  const run = (args, extraEnv) =>
    spawnSync(process.execPath, ['src/scripts/create-admin.js', ...args], {
      cwd: serverDir,
      env: { ...process.env, NODE_ENV: 'development', MONGODB_URI: '', ...extraEnv },
      encoding: 'utf8',
      timeout: 20_000,
    });

  it('refuses the throwaway in-memory database and never prints the password', () => {
    const secret = 'Very-secret-pass-123';
    const r = run([], { ADMIN_EMAIL: 'a@example.com', ADMIN_PASSWORD: secret });
    expect(r.status).toBe(1);
    expect(`${r.stdout}${r.stderr}`).toContain('MONGODB_URI is empty');
    expect(`${r.stdout}${r.stderr}`).not.toContain(secret);
  });

  it('rejects unknown command-line options (credentials are never taken as arguments)', () => {
    const r = run(['--password=hunter2']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Unknown option');
  });

  it('production refuses DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD', () => {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/config/env.js')"], {
      cwd: serverDir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://127.0.0.1:1/x',
        JWT_ACCESS_SECRET: 'a'.repeat(40),
        JWT_REFRESH_SECRET: 'b'.repeat(40),
        DEV_ADMIN_EMAIL: 'dev@example.com',
        DEV_ADMIN_PASSWORD: 'Dev-pass-12345',
      },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('DEV_ADMIN_EMAIL');
  });
});
