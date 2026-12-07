import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import { cookieSecure, env } from '../../config/env';
import { prisma } from '../../lib/prisma';

export const SESSION_COOKIE = 'nexus_sid';

/** Sessions are refreshed at most this often to avoid a write on every request. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
  };
}

/** Creates a server-side session and sets the opaque session cookie. */
export async function startSession(res: Response, userId: string, userAgent?: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await prisma.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt: new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000),
      userAgent: userAgent?.slice(0, 255) ?? null,
    },
  });
  res.cookie(SESSION_COOKIE, token, cookieOptions());
}

export function clearSessionCookie(res: Response): void {
  const { maxAge: _maxAge, ...options } = cookieOptions();
  res.clearCookie(SESSION_COOKIE, options);
}

/** Resolves a cookie token to an active session and user, or null. */
export async function resolveSession(token: string) {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { id: true, name: true, email: true, status: true, createdAt: true } } },
  });
  if (!session) return null;
  if (session.expiresAt <= new Date() || session.user.status !== 'active') {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  if (Date.now() - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    await prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return session;
}

export async function endSession(sessionId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { id: sessionId } });
}

/** Revokes every session of a user except the one in use (e.g. after a password change). */
export async function revokeOtherSessions(userId: string, keepSessionId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId, NOT: { id: keepSessionId } } });
}
