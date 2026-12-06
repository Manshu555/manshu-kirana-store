import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

export const ACCESS_COOKIE = 'mks_access';
export const REFRESH_COOKIE = 'mks_refresh';

/** Verifies the httpOnly access-token cookie and attaches the active user to `req.user`. */
export async function protect(req, _res, next) {
  const token = req.cookies?.[ACCESS_COOKIE];
  if (!token) return next(ApiError.unauthorized());

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
  } catch {
    return next(ApiError.unauthorized());
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive || user.refreshTokenVersion !== payload.ver) {
    return next(ApiError.unauthorized());
  }

  req.user = user;
  return next();
}

/** Attaches `req.user` when a valid access cookie exists, without failing guests. */
export async function optionalProtect(req, _res, next) {
  const token = req.cookies?.[ACCESS_COOKIE];
  if (!token) return next();
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
    const user = await User.findById(payload.sub);
    if (user && user.isActive && user.refreshTokenVersion === payload.ver) {
      req.user = user;
    }
  } catch {
    // Treat expired/invalid tokens as guest on public endpoints
  }
  return next();
}

/** Requires an authenticated admin account (`role === 'admin'`). */
export function adminOnly(req, _res, next) {
  if (!req.user) return next(ApiError.unauthorized());
  if (req.user.role !== 'admin') return next(ApiError.forbidden());
  return next();
}

/** Requires an authenticated delivery boy (`role === 'delivery'`) or store admin (`role === 'admin'`). */
export function deliveryOrAdminOnly(req, _res, next) {
  if (!req.user) return next(ApiError.unauthorized());
  if (req.user.role !== 'delivery' && req.user.role !== 'admin') return next(ApiError.forbidden());
  return next();
}

/** Checks Origin header on state-changing cookie-authenticated requests (§15.3 CSRF defence). */
export function checkOrigin(req, _res, next) {
  const origin = req.get('origin');
  if (origin && !env.clientOrigins.includes(origin)) {
    return next(ApiError.forbidden('Invalid request origin', 'FORBIDDEN'));
  }
  return next();
}
