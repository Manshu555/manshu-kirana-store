/**
 * Registers the delivery bot's webhook with Telegram. Run once by the shop owner after deploying:
 *
 *   npm run telegram:webhook -w server -- https://manshu-kirana-api.onrender.com
 *
 * Needs TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in the environment (the same values as the
 * deployed API). Prints only the result, never the token or secret.
 * After this the bot no longer works with getUpdates (Telegram allows one or the other).
 */
import 'dotenv/config';

const base = (process.argv[2] || '').replace(/\/+$/, '');
const token = process.env.TELEGRAM_BOT_TOKEN || '';
const secret = process.env.TELEGRAM_WEBHOOK_SECRET || '';

if (!/^https:\/\/[^\s/]+/.test(base)) {
  console.error('Usage: npm run telegram:webhook -w server -- https://<your-api-host>');
  process.exit(1);
}
if (!token || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
  console.error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET (32+ letters, digits, _ or -) first.');
  process.exit(1);
}

async function call(method, params) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.ok) throw new Error(`${method}: ${body.description || res.status}`);
  return body.result;
}

try {
  await call('setWebhook', {
    url: `${base}/api/v1/telegram/webhook`,
    secret_token: secret,
    allowed_updates: ['message', 'edited_message', 'callback_query'],
    drop_pending_updates: true,
    max_connections: 10,
  });
  await call('setMyCommands', {
    commands: [
      { command: 'route', description: 'Today’s delivery route' },
      { command: 'location', description: 'Send my location' },
      { command: 'help', description: 'Help' },
    ],
  });
  const info = await call('getWebhookInfo', {});
  console.log(`Webhook set: ${info.url} (pending updates: ${info.pending_update_count})`);
} catch (err) {
  console.error(`Failed: ${err.message}`);
  process.exit(1);
}
