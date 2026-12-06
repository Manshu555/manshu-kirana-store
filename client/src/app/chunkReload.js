/**
 * Recovery for stale pages after a deploy.
 * Every deploy renames the page bundles (assets/*-[hash].js) and removes the old ones. A tab opened
 * before the deploy still asks for the old names; the import fails and, without this, the screen goes
 * blank. We reload the page once so the browser picks up the new build. A short time guard stops a
 * reload loop if the file is missing for another reason.
 */
const KEY = 'mks_chunk_reload_at';
const GUARD_MS = 30_000;

/** True for the errors browsers and Vite raise when a code-split file cannot be loaded. */
export function isChunkLoadError(err) {
  const msg = String(err?.message || err || '');
  return (
    err?.name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Unable to preload CSS/i.test(msg) ||
    /'text\/html' is not a valid JavaScript MIME type/i.test(msg) ||
    /Expected a JavaScript.*module script/i.test(msg)
  );
}

/**
 * Reloads once per GUARD_MS. Returns true when a reload was started.
 * @param {{ getItem(k: string): string|null, setItem(k: string, v: string): void }} storage
 * @param {() => void} reload
 * @param {number} now
 */
export function reloadOnce(storage, reload, now = Date.now()) {
  let last = 0;
  try {
    last = Number(storage.getItem(KEY)) || 0;
  } catch {
    // storage blocked (private mode): still reload, the guard below is best effort
  }
  if (last && now - last < GUARD_MS) return false;
  try {
    storage.setItem(KEY, String(now));
  } catch {
    // ignore
  }
  reload();
  return true;
}

/** Listens for Vite's preload failure event and reloads once instead of showing a blank page. */
export function installChunkReload(win = window) {
  win.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce(win.sessionStorage, () => win.location.reload())) event.preventDefault();
  });
}
