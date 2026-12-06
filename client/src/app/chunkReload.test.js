import { describe, expect, it, vi } from 'vitest';
import { installChunkReload, isChunkLoadError, reloadOnce } from './chunkReload.js';

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

describe('stale bundle recovery', () => {
  it('recognises the errors browsers raise for a missing page bundle', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/CheckoutPage-abc.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true); // Firefox
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true); // Safari
    expect(isChunkLoadError(new Error("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'name')"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('reloads once, then not again within 30 seconds (no reload loop)', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(reloadOnce(storage, reload, 1_000_000)).toBe(true);
    expect(reloadOnce(storage, reload, 1_010_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadOnce(storage, reload, 1_031_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('still reloads when storage is blocked', () => {
    const reload = vi.fn();
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(reloadOnce(blocked, reload, 5)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("handles Vite's preload error event by reloading instead of throwing", () => {
    const listeners = {};
    const reload = vi.fn();
    const win = {
      addEventListener: (type, fn) => (listeners[type] = fn),
      sessionStorage: memoryStorage(),
      location: { reload },
    };
    installChunkReload(win);
    const event = { preventDefault: vi.fn() };
    listeners['vite:preloadError'](event);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });
});
