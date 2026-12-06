import { defineConfig } from 'vitest/config';

/**
 * Tests must never reach real services (audit M-2). `src/config/env.js` loads
 * server/.env, but dotenv does not overwrite variables that already exist, so
 * blanking them here keeps any real keys in a developer's .env out of test runs.
 * Tests that need a gateway set their own fake test values and remove them afterwards.
 */
const ISOLATED_ENV = {
  NODE_ENV: 'test',
  MONGODB_URI: '', // in-memory replica set only
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: '',
  RAZORPAY_WEBHOOK_SECRET: '',
  CLOUDINARY_CLOUD_NAME: '',
  CLOUDINARY_API_KEY: '',
  CLOUDINARY_API_SECRET: '',
  TELEGRAM_BOT_TOKEN: '',
  TELEGRAM_CHAT_ID: '',
  TELEGRAM_WEBHOOK_SECRET: '',
  TELEGRAM_BOT_USERNAME: '',
  DRIVER_APP_URL: '',
  DRIVER_SESSION_SECRET: '',
  ROUTING_PROVIDER: 'none', // tests inject fake planners; never call OSRM
  OSRM_BASE_URL: '',
  WHATSAPP_ENABLED: 'false',
  WHATSAPP_TOKEN: '',
  WHATSAPP_PHONE_NUMBER_ID: '',
  PROXY_SHARED_SECRET: '',
};

export default defineConfig({
  test: {
    environment: 'node',
    env: ISOLATED_ENV,
    testTimeout: 30000,
    hookTimeout: 180000,
    fileParallelism: false,
  },
});
