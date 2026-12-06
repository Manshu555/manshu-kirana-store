import { io } from 'socket.io-client';

/**
 * Live `route:update` signals for the admin routes page and the driver Mini App.
 * The payload is only { id, routeId, version, status, kind, reason }: pages re-fetch the details
 * through their own authenticated API. Polling stays on as the fallback (sockets may not reach
 * the API through every host), just slower while the socket is connected.
 *
 * @param {{ getAuth: () => Promise<object>, onUpdate: (p: object) => void, onConnection?: (connected: boolean) => void, connect?: Function }} opts
 *   getAuth returns { ticket } (admin) or { driverTicket } (driver); called on every (re)connect,
 *   because tickets are single use.
 * @returns {() => void} disconnect
 */
export function connectRouteUpdates({ getAuth, onUpdate, onConnection, connect = io }) {
  const socket = connect({
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    withCredentials: false,
    auth: (cb) => {
      Promise.resolve()
        .then(getAuth)
        .then((a) => cb(a || {}))
        .catch(() => cb({}));
    },
  });
  socket.on('connect', () => onConnection?.(true));
  socket.on('disconnect', () => onConnection?.(false));
  socket.on('connect_error', () => onConnection?.(false));
  socket.on('route:update', (p) => {
    if (p && typeof p === 'object' && typeof p.id === 'string') onUpdate(p);
  });
  return () => socket.disconnect();
}
