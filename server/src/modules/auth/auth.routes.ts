import { loginSchema, registerSchema, type ApiSuccess, type SessionDto } from '@nexus/shared';
import { Router } from 'express';
import { parse } from '../../lib/validate';
import { authenticate, authOf } from '../../middleware/auth';
import { authLimiter } from '../../middleware/rateLimit';
import { authenticateUser, buildSession, registerUser } from './auth.service';
import { clearSessionCookie, endSession, resolveSession, SESSION_COOKIE, startSession } from './session';

export const authRouter = Router();

authRouter.post('/register', authLimiter, async (req, res) => {
  const input = parse(registerSchema, req.body);
  const user = await registerUser(input);
  await startSession(res, user.id, req.get('user-agent'));
  res.status(201).json({ data: await buildSession(user) } satisfies ApiSuccess<SessionDto>);
});

authRouter.post('/login', authLimiter, async (req, res) => {
  const input = parse(loginSchema, req.body, 'Enter your email and password.');
  const user = await authenticateUser(input.email, input.password);
  await startSession(res, user.id, req.get('user-agent'));
  res.json({ data: await buildSession(user) } satisfies ApiSuccess<SessionDto>);
});

/** Idempotent: always clears the cookie, and ends the server session if one exists. */
authRouter.post('/logout', async (req, res) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token === 'string' && token.length <= 200) {
    const session = await resolveSession(token);
    if (session) await endSession(session.id);
  }
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get('/me', authenticate, async (req, res) => {
  const { user } = authOf(req);
  res.json({ data: await buildSession(user) } satisfies ApiSuccess<SessionDto>);
});
