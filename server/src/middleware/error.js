import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

export function notFound(req, _res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
}

const DEFAULT_CODES = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

/**
 * Error response: { success:false, message, code, params?, details? }.
 * `message` stays English (logs + fallback); the client translates `code` + `params`.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Something went wrong';
  let details = err.details;
  let code = err instanceof ApiError ? err.code : undefined;
  const params = err instanceof ApiError ? err.params : undefined;

  if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = `Invalid ${err.path}`;
    code = 'INVALID_ID';
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message, code: 'INVALID' }));
    message = details[0]?.message || 'Validation failed';
    code = 'VALIDATION_FAILED';
  } else if (err?.code === 11000) {
    status = 409;
    message = `Duplicate value for ${Object.keys(err.keyValue || {}).join(', ') || 'a unique field'}`;
    code = 'DUPLICATE';
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    message = 'Malformed JSON body';
    code = 'MALFORMED_JSON';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    message = 'Request body too large';
  }

  if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
    if (env.isProd && !(err instanceof ApiError)) message = 'Something went wrong. Please try again.';
  }
  if (!code || typeof code !== 'string') code = DEFAULT_CODES[status] || 'SERVER_ERROR';

  res.status(status).json({
    success: false,
    message,
    code,
    ...(params ? { params } : {}),
    ...(details ? { details } : {}),
    ...(env.isDev && status >= 500 ? { stack: err.stack } : {}),
  });
}
