import crypto from 'node:crypto';

/**
 * Verifies Telegram Mini App `initData` (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app):
 *   secret = HMAC_SHA256(key = "WebAppData", message = botToken)
 *   hash   = hex(HMAC_SHA256(key = secret, message = data_check_string))
 * data_check_string = every received field except `hash`, as "key=value", sorted by key, joined by "\n".
 *
 * @returns {{ ok: true, user: { id: string, firstName: string, username: string, languageCode: string }, authDate: Date }
 *         | { ok: false, reason: 'MISSING'|'BAD_HASH'|'EXPIRED'|'NO_USER' }}
 */
export function verifyInitData(initData, botToken, { maxAgeSeconds = 3600, now = Date.now() } = {}) {
  if (typeof initData !== 'string' || !initData || initData.length > 4096 || !botToken) return { ok: false, reason: 'MISSING' };
  let params;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { ok: false, reason: 'MISSING' };
  }
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/.test(hash)) return { ok: false, reason: 'BAD_HASH' };
  const keys = [...new Set([...params.keys()])].filter((k) => k !== 'hash');
  // A repeated key is ambiguous: refuse rather than guess which one Telegram signed.
  if (keys.some((k) => params.getAll(k).length !== 1)) return { ok: false, reason: 'BAD_HASH' };
  const dataCheckString = keys
    .sort()
    .map((k) => `${k}=${params.get(k)}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = crypto.createHmac('sha256', secret).update(dataCheckString).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return { ok: false, reason: 'BAD_HASH' };

  const authDate = Number(params.get('auth_date'));
  if (!Number.isSafeInteger(authDate) || authDate <= 0) return { ok: false, reason: 'EXPIRED' };
  const age = now / 1000 - authDate;
  if (age > maxAgeSeconds || age < -60) return { ok: false, reason: 'EXPIRED' };

  let user;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch {
    user = null;
  }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return { ok: false, reason: 'NO_USER' };
  return {
    ok: true,
    user: { id: String(user.id), firstName: String(user.first_name || ''), username: String(user.username || ''), languageCode: String(user.language_code || '') },
    authDate: new Date(authDate * 1000),
  };
}

/** Test helper / reference: signs fields the way Telegram does. */
export function signInitData(fields, botToken) {
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.keys()]
    .sort()
    .map((k) => `${k}=${params.get(k)}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  params.set('hash', crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex'));
  return params.toString();
}
