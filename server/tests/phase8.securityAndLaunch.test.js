import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { setupTestApp, teardown } from './helpers.js';
import { ORIGIN, registerAdmin } from './phase5.helpers.js';
import { StoreSettings } from '../src/models/StoreSettings.js';
import { proxyTrust } from '../src/middleware/proxyTrust.js';

let app;
let admin;

beforeAll(async () => {
  app = await setupTestApp();
  admin = await registerAdmin(app);
});

afterAll(teardown);

describe('Phase 8 — Security hardening & launch acceptance gate', () => {
  it('blocks setting deploymentStage to pilot/production without owner launchAcceptance', async () => {
    await StoreSettings.updateOne(
      { _id: 'store' },
      { $set: { deploymentStage: 'development', launchAcceptance: { acceptedBy: null, acceptedAt: null, docVersion: '' } } },
    );

    const cur = (await admin.agent.get('/api/v1/admin/settings')).body.data.settings;
    const blocked = await admin.agent
      .put('/api/v1/admin/settings')
      .set('Origin', ORIGIN)
      .send({ storeName: cur.storeName, deploymentStage: 'pilot' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('LAUNCH_ACCEPTANCE_REQUIRED');

    const accept = await admin.agent
      .post('/api/v1/admin/store/accept-launch')
      .set('Origin', ORIGIN)
      .send({ stage: 'pilot', docVersion: 'Rev 3.1', confirmed: true });
    expect(accept.status).toBe(200);
    expect(accept.body.data.settings.deploymentStage).toBe('pilot');
    expect(accept.body.data.settings.launchAcceptance?.docVersion).toBe('Rev 3.1');
  });

  it('strips $-prefixed NoSQL operator keys from request bodies cleanly in Express 5', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: { $ne: '' }, password: 'Password123' });
    // After stripping $ne, email is `{}` which fails zod string validation (400), never hits Mongo query with $ne
    expect(res.status).toBe(400);
  });

  it('trusts X-Client-IP only when X-Proxy-Secret matches PROXY_SHARED_SECRET', () => {
    process.env.PROXY_SHARED_SECRET = 'super-secret-proxy-token-12345';
    const makeReq = (secret, clientIp) => ({
      ip: '10.0.0.1',
      get: (h) => {
        const k = h.toLowerCase();
        if (k === 'x-proxy-secret') return secret;
        if (k === 'x-client-ip') return clientIp;
        return undefined;
      },
    });

    const spoofed = makeReq('wrong-secret', '203.0.113.99');
    proxyTrust(spoofed, {}, () => {});
    expect(spoofed.trustedClientIp).toBe('10.0.0.1');

    const trusted = makeReq('super-secret-proxy-token-12345', '203.0.113.99');
    proxyTrust(trusted, {}, () => {});
    expect(trusted.trustedClientIp).toBe('203.0.113.99');

    delete process.env.PROXY_SHARED_SECRET;
  });
});
