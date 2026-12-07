import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@nexus/shared';
import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated, state-changing requests (defence in depth on top of
 * SameSite=Lax cookies):
 *   1. A custom header is required. Browsers cannot attach custom headers cross-origin without a
 *      CORS preflight, and the CORS policy only admits the configured client origins.
 *   2. When the browser sends an Origin header, it must be one of the allowed origins.
 */
export function csrfProtection(allowedOrigins: string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
      return next(new AppError(403, 'CSRF_REJECTED', 'Request rejected by cross-site request protection.'));
    }
    const origin = req.get('origin');
    if (origin && !allowed.has(origin.replace(/\/$/, ''))) {
      return next(new AppError(403, 'CSRF_REJECTED', 'Request rejected by cross-site request protection.'));
    }
    next();
  };
}
