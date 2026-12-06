import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';

// Audit M-2: real credentials from server/.env must not leak into test runs.
const MUST_BE_BLANK = [
  'MONGODB_URI',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'WHATSAPP_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'PROXY_SHARED_SECRET',
];

describe('test environment isolation (audit M-2)', () => {
  it('runs with NODE_ENV=test', () => {
    expect(env.isTest).toBe(true);
  });

  it('has no external-service credentials loaded from .env', () => {
    const leaked = MUST_BE_BLANK.filter((k) => (process.env[k] ?? '') !== '' || (env[k] ?? '') !== '');
    expect(leaked).toEqual([]);
  });

  it('keeps WhatsApp sending off', () => {
    expect(env.WHATSAPP_ENABLED).toBe(false);
  });
});
