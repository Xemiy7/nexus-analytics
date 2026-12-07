import { can, WORKSPACE_HEADER, type Currency, type Permission } from '@nexus/shared';
import type { RequestHandler } from 'express';
import { AppError, badRequest, forbidden, notFound, unauthenticated } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { resolveSession, SESSION_COOKIE } from '../modules/auth/session';

/** Requires a valid session cookie and attaches `req.auth`. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return next(unauthenticated());
  const session = await resolveSession(token);
  if (!session) return next(unauthenticated('Your session has expired. Please sign in again.'));
  req.auth = {
    sessionId: session.id,
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      createdAt: session.user.createdAt,
    },
  };
  next();
};

const WORKSPACE_ID_PATTERN = /^[a-z0-9]{10,40}$/i;

/**
 * Resolves the workspace named in the X-Workspace-Id header and verifies the signed-in user is
 * a member. Non-members get 404 rather than 403, so workspace IDs cannot be probed.
 * Every tenant-scoped service receives `req.workspace.id` from here, never from the client body.
 */
export const requireWorkspace: RequestHandler = async (req, _res, next) => {
  if (!req.auth) return next(unauthenticated());
  const workspaceId = req.get(WORKSPACE_HEADER);
  if (!workspaceId) return next(badRequest(`The ${WORKSPACE_HEADER} header is required.`));
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) return next(notFound('Workspace not found.'));

  const membership = await prisma.workspaceMember.findUnique({
    where: { userId_workspaceId: { userId: req.auth.user.id, workspaceId } },
    include: { workspace: true },
  });
  if (!membership) return next(notFound('Workspace not found.'));

  req.workspace = {
    id: membership.workspace.id,
    name: membership.workspace.name,
    currency: membership.workspace.currency as Currency,
    timezone: membership.workspace.timezone,
    isDemo: membership.workspace.isDemo,
    role: membership.role,
    memberId: membership.id,
  };
  next();
};

/** Requires the current member's role to grant a permission (see PERMISSIONS in @nexus/shared). */
export function requirePermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    if (!req.workspace) return next(new AppError(500, 'INTERNAL_ERROR', 'Workspace context missing.'));
    if (!can(req.workspace.role, permission)) return next(forbidden());
    next();
  };
}

/** Narrowing helpers for handlers that run after the middleware above. */
export function authOf(req: Express.Request) {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}

export function workspaceOf(req: Express.Request) {
  if (!req.workspace) throw new AppError(500, 'INTERNAL_ERROR', 'Workspace context missing.');
  return req.workspace;
}
