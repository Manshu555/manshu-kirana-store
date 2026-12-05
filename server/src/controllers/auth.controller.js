import { ACCESS_COOKIE, REFRESH_COOKIE } from '../middleware/auth.js';
import {
  checkSession,
  clearAuthCookies,
  forgotPassword,
  loginUser,
  logoutSession,
  refreshSession,
  registerUser,
  resetPassword,
  setAuthCookies,
  updateUserPreferences,
} from '../services/auth.service.js';

export async function register(req, res) {
  const { user, tokens } = await registerUser(req.valid.body);
  setAuthCookies(res, tokens);
  res.status(201).json({ success: true, data: { user } });
}

export async function login(req, res) {
  const { user, tokens } = await loginUser(req.valid.body);
  setAuthCookies(res, tokens);
  res.json({ success: true, data: { user } });
}

export async function logout(req, res) {
  await logoutSession(req.cookies?.[ACCESS_COOKIE], req.valid.body || {});
  clearAuthCookies(res);
  res.json({ success: true, data: { loggedOut: true } });
}

export async function refresh(req, res) {
  try {
    const { user, tokens } = await refreshSession(req.cookies?.[REFRESH_COOKIE]);
    setAuthCookies(res, tokens);
    res.json({ success: true, data: { user } });
  } catch (err) {
    clearAuthCookies(res);
    throw err;
  }
}

export async function forgot(req, res) {
  await forgotPassword(req.valid.body.email);
  res.json({
    success: true,
    data: {
      code: 'RESET_SENT',
      message: 'If an account exists for this email, reset instructions have been prepared.',
    },
  });
}

export async function reset(req, res) {
  await resetPassword({ token: req.valid.params.token, password: req.valid.body.password });
  clearAuthCookies(res);
  res.json({
    success: true,
    data: {
      code: 'PASSWORD_RESET_DONE',
      message: 'Your password has been updated. Please log in with your new password.',
    },
  });
}

export async function me(req, res) {
  res.json({ success: true, data: { user: req.user.toPublicDTO() } });
}

export async function session(req, res) {
  const { user, tokens, clearCookies } = await checkSession(
    req.cookies?.[ACCESS_COOKIE],
    req.cookies?.[REFRESH_COOKIE],
  );
  if (tokens) setAuthCookies(res, tokens);
  else if (clearCookies) clearAuthCookies(res);
  res.json({ success: true, data: { user } });
}

export async function updatePreferences(req, res) {
  const user = await updateUserPreferences(req.user, req.valid.body);
  res.json({ success: true, data: { user } });
}
