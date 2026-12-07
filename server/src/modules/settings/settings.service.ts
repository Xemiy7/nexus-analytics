import type { Currency, MemberDto, Role, UpdateWorkspaceInput, WorkspaceSettingsDto } from '@nexus/shared';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { prisma } from '../../lib/prisma';

function toSettingsDto(w: {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}): WorkspaceSettingsDto {
  return {
    id: w.id,
    name: w.name,
    currency: w.currency as Currency,
    timezone: w.timezone,
    isDemo: w.isDemo,
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
  };
}

export async function getWorkspaceSettings(workspaceId: string): Promise<WorkspaceSettingsDto> {
  return toSettingsDto(await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } }));
}

/**
 * Updates workspace settings. Changing the currency relabels figures only; it does not convert
 * historical amounts (documented limitation), and new imports are stamped with the new currency.
 */
export async function updateWorkspaceSettings(
  workspaceId: string,
  userId: string,
  input: UpdateWorkspaceInput,
): Promise<WorkspaceSettingsDto> {
  const workspace = await prisma.$transaction(async (tx) => {
    const updated = await tx.workspace.update({ where: { id: workspaceId }, data: input });
    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'workspace.updated',
        entityType: 'workspace',
        entityId: workspaceId,
        metadata: { changes: input },
      },
    });
    return updated;
  });
  return toSettingsDto(workspace);
}

export async function listMembers(workspaceId: string, currentUserId: string): Promise<MemberDto[]> {
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
  });
  const rank: Record<Role, number> = { owner: 0, admin: 1, analyst: 2 };
  return members
    .map((m) => ({
      id: m.id,
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
      isCurrentUser: m.user.id === currentUserId,
    }))
    .sort((a, b) => rank[a.role] - rank[b.role]);
}

interface Actor {
  userId: string;
  role: Role;
}

/** Loads a member of this workspace and applies the rules every member mutation shares. */
async function loadTarget(workspaceId: string, memberId: string, actor: Actor) {
  const target = await prisma.workspaceMember.findFirst({ where: { id: memberId, workspaceId } });
  if (!target) throw notFound('Member not found.');
  if (target.userId === actor.userId)
    throw new AppError(400, 'VALIDATION_ERROR', 'You cannot change your own membership.');
  if (target.role === 'owner') throw forbidden('The workspace owner cannot be changed.');
  return target;
}

/** Only the owner may grant or revoke the administrator role. */
export async function changeMemberRole(
  workspaceId: string,
  memberId: string,
  role: Exclude<Role, 'owner'>,
  actor: Actor,
) {
  if (actor.role !== 'owner') throw forbidden('Only the workspace owner can change roles.');
  const target = await loadTarget(workspaceId, memberId, actor);
  if (target.role === role) return;
  await prisma.$transaction([
    prisma.workspaceMember.update({ where: { id: target.id }, data: { role } }),
    prisma.auditLog.create({
      data: {
        workspaceId,
        userId: actor.userId,
        action: 'member.role_changed',
        entityType: 'workspace_member',
        entityId: target.id,
        metadata: { from: target.role, to: role },
      },
    }),
  ]);
}

/** Owners can remove admins and analysts; admins can remove analysts only. */
export async function removeMember(workspaceId: string, memberId: string, actor: Actor) {
  const target = await loadTarget(workspaceId, memberId, actor);
  if (actor.role === 'admin' && target.role !== 'analyst') throw forbidden('Administrators can only remove analysts.');
  await prisma.$transaction([
    prisma.workspaceMember.delete({ where: { id: target.id } }),
    prisma.auditLog.create({
      data: {
        workspaceId,
        userId: actor.userId,
        action: 'member.removed',
        entityType: 'workspace_member',
        entityId: target.id,
        metadata: { role: target.role, userId: target.userId },
      },
    }),
  ]);
}
