/**
 * Error with an HTTP status, an English message (logs + fallback), a stable `code`
 * the client translates, and `params` for the translated message (ARCHITECTURE.md §6).
 */
export class ApiError extends Error {
  constructor(status, message, details, { code, params } = {}) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
    this.params = params;
  }

  /** ApiError.coded(409, 'INSUFFICIENT_STOCK', 'Only 2 left', { available: 2 }) */
  static coded(status, code, message, params, details) {
    return new ApiError(status, message, details, { code, params });
  }
  static badRequest(msg = 'Bad request', details, code) {
    return new ApiError(400, msg, details, { code });
  }
  static unauthorized(msg = 'Please log in to continue', code = 'UNAUTHORIZED') {
    return new ApiError(401, msg, undefined, { code });
  }
  static forbidden(msg = 'You do not have permission to do this', code = 'FORBIDDEN') {
    return new ApiError(403, msg, undefined, { code });
  }
  static notFound(msg = 'Not found', code = 'NOT_FOUND') {
    return new ApiError(404, msg, undefined, { code });
  }
  static conflict(msg = 'Conflict', details, code = 'CONFLICT') {
    return new ApiError(409, msg, details, { code });
  }
  static unavailable(msg = 'Service unavailable', code = 'SERVICE_UNAVAILABLE') {
    return new ApiError(503, msg, undefined, { code });
  }
}
