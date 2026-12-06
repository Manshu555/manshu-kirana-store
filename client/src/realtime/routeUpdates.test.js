import { describe, expect, it, vi } from 'vitest';
import { connectRouteUpdates } from './routeUpdates.js';

function fakeSocket() {
  const handlers = {};
  return {
    handlers,
    on: (e, fn) => void (handlers[e] = fn),
    disconnect: vi.fn(),
  };
}

describe('route update signals', () => {
  it('fetches a fresh ticket for each connection and forwards valid updates only', async () => {
    const sock = fakeSocket();
    let opts;
    const getAuth = vi.fn(async () => ({ driverTicket: 'tkt' }));
    const onUpdate = vi.fn();
    const onConnection = vi.fn();
    const stop = connectRouteUpdates({ getAuth, onUpdate, onConnection, connect: (o) => ((opts = o), sock) });

    const auth = await new Promise((resolve) => opts.auth(resolve));
    expect(auth).toEqual({ driverTicket: 'tkt' });
    await new Promise((resolve) => opts.auth(resolve));
    expect(getAuth).toHaveBeenCalledTimes(2);

    sock.handlers.connect();
    expect(onConnection).toHaveBeenLastCalledWith(true);
    sock.handlers['route:update']({ id: 'r1', version: 3 });
    sock.handlers['route:update']('junk');
    expect(onUpdate).toHaveBeenCalledTimes(1);
    sock.handlers.disconnect();
    expect(onConnection).toHaveBeenLastCalledWith(false);
    stop();
    expect(sock.disconnect).toHaveBeenCalled();
  });

  it('connects without a ticket when one cannot be fetched (polling keeps working)', async () => {
    let opts;
    connectRouteUpdates({ getAuth: async () => { throw new Error('offline'); }, onUpdate: () => {}, connect: (o) => ((opts = o), fakeSocket()) });
    expect(await new Promise((resolve) => opts.auth(resolve))).toEqual({});
  });
});
