import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';
import { AppError } from '../lib/errors';

function limiter(windowMinutes: number, limit: number, message: string) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', message)),
  });
}

/** Sign-in and sign-up attempts per client IP. */
export const authLimiter = limiter(
  15,
  env.AUTH_RATE_LIMIT_MAX,
  'Too many attempts. Please wait a few minutes and try again.',
);

/** Password changes are sensitive and should be rare. */
export const sensitiveLimiter = limiter(
  15,
  Math.max(5, Math.floor(env.AUTH_RATE_LIMIT_MAX / 2)),
  'Too many attempts. Please wait a few minutes and try again.',
);

/** CSV parsing is the most expensive endpoint. */
export const importLimiter = limiter(15, 60, 'Too many imports in a short period. Please wait and try again.');

/** Broad ceiling for the whole API. */
export const apiLimiter = limiter(15, 3000, 'Too many requests. Please slow down.');
