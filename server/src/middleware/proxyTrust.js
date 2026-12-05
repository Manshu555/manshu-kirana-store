import crypto from 'node:crypto';
import { env } from '../config/env.js';

function timingSafeStrEqual(a, b) {
  if (!a || !b) return false;
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Resolves the real client IP only when the Cloudflare Pages Function proxy
 * presents the shared secret (`X-Proxy-Secret`), preventing header spoofing (§15.3).
 */
export function proxyTrust(req, _res, next) {
  const secret = process.env.PROXY_SHARED_SECRET || env.PROXY_SHARED_SECRET;
  const presented = req.get('x-proxy-secret');
  const forwardedIp = req.get('x-client-ip');
  if (secret && presented && forwardedIp && timingSafeStrEqual(presented, secret)) {
    req.trustedClientIp = String(forwardedIp).split(',')[0].trim();
  } else {
    req.trustedClientIp = req.ip;
  }
  next();
}

function stripUnsafeMongoKeys(obj) {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) stripUnsafeMongoKeys(item);
    return;
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete obj[key];
    } else {
      stripUnsafeMongoKeys(obj[key]);
    }
  }
}

/** Express 5-safe NoSQL injection guard (sanitizes req.body and req.params in place). */
export function sanitizeMongoKeys(req, _res, next) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    stripUnsafeMongoKeys(req.body);
  }
  if (req.params && typeof req.params === 'object') {
    stripUnsafeMongoKeys(req.params);
  }
  next();
}
