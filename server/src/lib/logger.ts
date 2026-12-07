import { pino } from 'pino';
import { env, isTest } from '../config/env';

/**
 * Structured logger. Secrets are redacted at the source: cookies, authorization headers,
 * Set-Cookie responses and any password-like body fields never reach the log output.
 */
export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  base: { service: 'nexus-api' },
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'res.headers["set-cookie"]',
      '*.password',
      '*.currentPassword',
      '*.newPassword',
      '*.passwordHash',
      '*.token',
    ],
    censor: '[REDACTED]',
  },
  // ISO timestamps are easier to correlate across services than epoch millis.
  timestamp: pino.stdTimeFunctions.isoTime,
});
