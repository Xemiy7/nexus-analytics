import {
  changePasswordSchema,
  updateMemberSchema,
  updateProfileSchema,
  updateWorkspaceSchema,
  type ApiSuccess,
  type MemberDto,
  type UserDto,
  type WorkspaceSettingsDto,
} from '@nexus/shared';
import { Router } from 'express';
import { prisma } from '../../lib/prisma';
import { parse } from '../../lib/validate';
import { authOf, requirePermission, requireWorkspace, workspaceOf } from '../../middleware/auth';
import { sensitiveLimiter } from '../../middleware/rateLimit';
import { changePassword, toUserDto } from '../auth/auth.service';
import { revokeOtherSessions } from '../auth/session';
import {
  changeMemberRole,
  getWorkspaceSettings,
  listMembers,
  removeMember,
  updateWorkspaceSettings,
} from './settings.service';

export const settingsRouter = Router();

/* ------------------------- Profile (user-scoped) ------------------------- */

settingsRouter.patch('/profile', async (req, res) => {
  const { user } = authOf(req);
  const input = parse(updateProfileSchema, req.body);
  const updated = await prisma.user.update({ where: { id: user.id }, data: { name: input.name } });
  res.json({ data: toUserDto(updated) } satisfies ApiSuccess<UserDto>);
});

settingsRouter.post('/profile/password', sensitiveLimiter, async (req, res) => {
  const auth = authOf(req);
  const input = parse(changePasswordSchema, req.body);
  await changePassword(auth.user.id, input.currentPassword, input.newPassword);
  // Other devices must sign in again with the new password.
  await revokeOtherSessions(auth.user.id, auth.sessionId);
  res.status(204).end();
});

/* ---------------------- Workspace (workspace-scoped) --------------------- */

settingsRouter.get('/workspace', requireWorkspace, async (req, res) => {
  const workspace = workspaceOf(req);
  res.json({ data: await getWorkspaceSettings(workspace.id) } satisfies ApiSuccess<WorkspaceSettingsDto>);
});

settingsRouter.patch('/workspace', requireWorkspace, requirePermission('editWorkspace'), async (req, res) => {
  const workspace = workspaceOf(req);
  const input = parse(updateWorkspaceSchema, req.body);
  const updated = await updateWorkspaceSettings(workspace.id, authOf(req).user.id, input);
  res.json({ data: updated } satisfies ApiSuccess<WorkspaceSettingsDto>);
});

settingsRouter.get('/members', requireWorkspace, async (req, res) => {
  const workspace = workspaceOf(req);
  res.json({ data: await listMembers(workspace.id, authOf(req).user.id) } satisfies ApiSuccess<MemberDto[]>);
});

settingsRouter.patch('/members/:memberId', requireWorkspace, requirePermission('manageMembers'), async (req, res) => {
  const workspace = workspaceOf(req);
  const { role } = parse(updateMemberSchema, req.body);
  await changeMemberRole(workspace.id, String(req.params.memberId), role, {
    userId: authOf(req).user.id,
    role: workspace.role,
  });
  res.json({ data: await listMembers(workspace.id, authOf(req).user.id) } satisfies ApiSuccess<MemberDto[]>);
});

settingsRouter.delete('/members/:memberId', requireWorkspace, requirePermission('manageMembers'), async (req, res) => {
  const workspace = workspaceOf(req);
  await removeMember(workspace.id, String(req.params.memberId), { userId: authOf(req).user.id, role: workspace.role });
  res.status(204).end();
});
