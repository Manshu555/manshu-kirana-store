import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../middleware/auth.js';

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;
const ACCESS_TTL_MS = 15 * 60 * 1000;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const hashToken = (raw) => crypto.createHash('sha256').update(String(raw)).digest('hex');

export function signTokens(user) {
  const sub = String(user._id);
  const ver = user.refreshTokenVersion || 0;
  const accessToken = jwt.sign({ sub, role: user.role, ver, type: 'access' }, env.JWT_ACCESS_SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign({ sub, ver, type: 'refresh' }, env.JWT_REFRESH_SECRET, { expiresIn: '7d' });
  return { accessToken, refreshToken };
}

export function setAuthCookies(res, { accessToken, refreshToken }) {
  const base = { httpOnly: true, sameSite: 'lax', secure: env.isProd };
  res.cookie(ACCESS_COOKIE, accessToken, { ...base, path: '/', maxAge: ACCESS_TTL_MS });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...base, path: '/api/v1/auth', maxAge: REFRESH_TTL_MS });
}

export function clearAuthCookies(res) {
  const base = { httpOnly: true, sameSite: 'lax', secure: env.isProd };
  res.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base, path: '/api/v1/auth' });
}

export async function registerUser({ name, email, phone, password, preferences }) {
  const lowerEmail = email.toLowerCase();
  const existingEmail = await User.findOne({ email: lowerEmail }).select('_id').lean();
  if (existingEmail) {
    throw ApiError.coded(409, 'EMAIL_TAKEN', 'An account with this email already exists');
  }
  if (phone) {
    const existingPhone = await User.findOne({ phone }).select('_id').lean();
    if (existingPhone) {
      throw ApiError.coded(409, 'PHONE_TAKEN', 'An account with this phone number already exists');
    }
  }

  const user = await User.create({
    name,
    email: lowerEmail,
    ...(phone ? { phone } : {}),
    password,
    role: 'customer',
    preferences: {
      language: preferences?.language === 'hi' ? 'hi' : 'en',
      largeText: Boolean(preferences?.largeText),
      audioHints: Boolean(preferences?.audioHints),
      visualMode: Boolean(preferences?.visualMode),
    },
  });

  return { user: user.toPublicDTO(), tokens: signTokens(user) };
}

export async function loginUser({ email, password }) {
  const lowerEmail = email.toLowerCase();
  const user = await User.findOne({ email: lowerEmail }).select('+password');
  if (!user || !user.isActive) {
    throw ApiError.coded(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    const minutes = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60_000));
    throw ApiError.coded(429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Please try again later.', { minutes });
  }

  const match = await user.comparePassword(password);
  if (!match) {
    const failed = (user.failedLoginCount || 0) + 1;
    if (failed >= MAX_FAILED_LOGINS) {
      user.failedLoginCount = 0;
      user.lockUntil = new Date(Date.now() + LOCKOUT_MS);
    } else {
      user.failedLoginCount = failed;
      user.lockUntil = null;
    }
    await user.save();
    throw ApiError.coded(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.failedLoginCount > 0 || user.lockUntil) {
    user.failedLoginCount = 0;
    user.lockUntil = null;
    await user.save();
  }

  return { user: user.toPublicDTO(), tokens: signTokens(user) };
}

export async function refreshSession(refreshToken) {
  if (!refreshToken) throw ApiError.unauthorized();
  let payload;
  try {
    payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
  } catch {
    throw ApiError.unauthorized();
  }
  if (payload.type !== 'refresh') throw ApiError.unauthorized();

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive || user.refreshTokenVersion !== payload.ver) {
    throw ApiError.unauthorized();
  }

  return { user: user.toPublicDTO(), tokens: signTokens(user) };
}

/**
 * Checks current cookies without failing with 401 for guests.
 * If access token is expired/missing and refresh token is valid, silently rotates cookies.
 */
export async function checkSession(accessToken, refreshToken) {
  if (accessToken) {
    try {
      const payload = jwt.verify(accessToken, env.JWT_ACCESS_SECRET);
      const user = await User.findById(payload.sub);
      if (user && user.isActive && user.refreshTokenVersion === payload.ver) {
        return { user: user.toPublicDTO(), tokens: null };
      }
    } catch {
      /* fall through to refresh check */
    }
  }
  if (refreshToken) {
    try {
      return await refreshSession(refreshToken);
    } catch {
      return { user: null, tokens: null, clearCookies: true };
    }
  }
  return { user: null, tokens: null };
}

export async function logoutSession(accessToken, { allDevices = false } = {}) {
  if (!allDevices || !accessToken) return;
  try {
    const payload = jwt.verify(accessToken, env.JWT_ACCESS_SECRET);
    await User.updateOne({ _id: payload.sub }, { $inc: { refreshTokenVersion: 1 } });
  } catch {
    /* expired/invalid token on logout is fine */
  }
}

export async function forgotPassword(email) {
  const user = await User.findOne({ email: email.toLowerCase(), isActive: true });
  if (!user) return;

  const rawToken = crypto.randomBytes(32).toString('hex');
  user.resetPasswordTokenHash = hashToken(rawToken);
  user.resetPasswordExpires = new Date(Date.now() + RESET_TTL_MS);
  await user.save({ validateBeforeSave: false });

  // Development-only console link (§15.2); refused in production at boot and never returned in responses.
  if (env.isDev && env.DEV_LOG_RESET_LINKS) {
    const origin = env.clientOrigins[0] || 'http://localhost:5173';
    console.info(`[dev] Password reset link for ${user.email}: ${origin}/reset-password/${rawToken}`);
  }
}

export async function resetPassword({ token, password }) {
  const tokenHash = hashToken(token);
  const user = await User.findOne({
    resetPasswordTokenHash: tokenHash,
    resetPasswordExpires: { $gt: new Date() },
    isActive: true,
  }).select('+resetPasswordTokenHash +resetPasswordExpires +password');

  if (!user) {
    throw ApiError.coded(400, 'RESET_TOKEN_INVALID', 'This reset link is invalid or has expired');
  }

  user.password = password;
  user.resetPasswordTokenHash = null;
  user.resetPasswordExpires = null;
  user.failedLoginCount = 0;
  user.lockUntil = null;
  user.refreshTokenVersion = (user.refreshTokenVersion || 0) + 1;
  await user.save();
}

export async function updateUserPreferences(user, patch) {
  user.preferences = {
    language: patch.language ?? user.preferences?.language ?? 'en',
    largeText: patch.largeText ?? user.preferences?.largeText ?? false,
    audioHints: patch.audioHints ?? user.preferences?.audioHints ?? false,
    visualMode: patch.visualMode ?? user.preferences?.visualMode ?? false,
  };
  await user.save();
  return user.toPublicDTO();
}
