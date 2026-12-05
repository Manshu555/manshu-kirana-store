import { ApiError } from '../utils/ApiError.js';

/**
 * Validates req.body / req.query / req.params with zod schemas.
 * Parsed values are placed on req.valid.{body,query,params}
 * (Express 5 makes req.query read-only).
 */
export const validate = (schemas) => (req, _res, next) => {
  req.valid = req.valid || {};
  for (const key of ['params', 'query', 'body']) {
    if (!schemas[key]) continue;
    const result = schemas[key].safeParse(req[key] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({
        field: i.path.join('.') || key,
        message: i.message,
      }));
      return next(ApiError.badRequest(details[0]?.message || 'Invalid input', details));
    }
    req.valid[key] = result.data;
  }
  next();
};
