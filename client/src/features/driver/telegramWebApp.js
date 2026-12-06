/**
 * Loads Telegram's official Mini App script only on the driver page (never in the storefront bundle)
 * and returns window.Telegram.WebApp, or null outside Telegram.
 */
const SDK_URL = 'https://telegram.org/js/telegram-web-app.js';
let loading = null;

export function loadTelegramWebApp() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.Telegram?.WebApp) return Promise.resolve(window.Telegram.WebApp);
  loading ||= new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = SDK_URL;
    s.async = true;
    s.onload = () => resolve(window.Telegram?.WebApp || null);
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  });
  return loading;
}

/** Opens a link outside the Mini App (Google Maps, phone dialer fallback). */
export function openExternal(tg, url) {
  if (tg?.openLink) tg.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

/** Telegram's native confirm when available. */
export function confirmAction(tg, message) {
  if (tg?.showConfirm && tg.isVersionAtLeast?.('6.2')) return new Promise((resolve) => tg.showConfirm(message, resolve));
  return Promise.resolve(window.confirm(message));
}
