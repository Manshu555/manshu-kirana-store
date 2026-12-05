import { ApiError } from '../utils/ApiError.js';

/** zod issue → stable field-level code for client translation. */
function issueCode(issue) {
  if (issue.code === 'too_small') return issue.minimum === 1 && issue.origin === 'string' ? 'REQUIRED' : 'TOO_SMALL';
  if (issue.code === 'too_big') return 'TOO_BIG';
  if (issue.code === 'invalid_type') return issue.input === undefined ? 'REQUIRED' : 'INVALID_TYPE';
  if (issue.code === 'invalid_format' || issue.code === 'invalid_string') return 'INVALID_FORMAT';
  if (issue.code === 'invalid_value' || issue.code === 'invalid_enum_value') return 'INVALID_VALUE';
  if (issue.code === 'custom' && issue.params?.code) return issue.params.code;
  return 'INVALID';
}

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
        code: issueCode(i),
      }));
      return next(ApiError.badRequest(details[0]?.message || 'Invalid input', details, 'VALIDATION_FAILED'));
    }
    req.valid[key] = result.data;
  }
  next();
};
