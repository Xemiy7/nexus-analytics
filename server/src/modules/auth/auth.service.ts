import type { RegisterInput, SessionDto, UserDto } from '@nexus/shared';
import { Prisma } from '@prisma/client';
import { AppError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { listWorkspacesForUser } from '../workspaces/workspaces.service';
import { dummyHash, hashPassword, verifyPassword } from './password';

export function toUserDto(user: { id: string; name: string; email: string; createdAt: Date }): UserDto {
  return { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt.toISOString() };
}

export async function buildSession(user: {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
}): Promise<SessionDto> {
  return { user: toUserDto(user), workspaces: await listWorkspacesForUser(user.id) };
}

/**
 * Registration necessarily tells the caller when an address cannot be used. The message is
 * deliberately non-committal, the endpoint is rate limited, and no other detail is returned.
 */
const EMAIL_UNAVAILABLE = new AppError(
  409,
  'EMAIL_UNAVAILABLE',
  'We could not create an account with these details. If you already have an account, sign in instead.',
);

/** Creates a user and their first workspace (as owner) in one transaction. */
export async function registerUser(
  input: Required<Pick<RegisterInput, 'name' | 'email' | 'password' | 'workspaceName'>>,
) {
  const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw EMAIL_UNAVAILABLE;

  const passwordHash = await hashPassword(input.password);
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { name: input.name, email: input.email, passwordHash } });
      const workspace = await tx.workspace.create({ data: { name: input.workspaceName } });
      await tx.workspaceMember.create({ data: { userId: user.id, workspaceId: workspace.id, role: 'owner' } });
      await tx.auditLog.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          action: 'workspace.created',
          entityType: 'workspace',
          entityId: workspace.id,
        },
      });
      return user;
    });
  } catch (err) {
    // Lost a race with a concurrent registration for the same address.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw EMAIL_UNAVAILABLE;
    throw err;
  }
}

const INVALID_CREDENTIALS = new AppError(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.');

/** Verifies credentials in constant-ish time regardless of whether the account exists. */
export async function authenticateUser(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await verifyPassword(await dummyHash(), password);
    throw INVALID_CREDENTIALS;
  }
  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid || user.status !== 'active') throw INVALID_CREDENTIALS;
  return user;
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields are invalid.', {
      currentPassword: ['The current password is incorrect.'],
    });
  }
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(newPassword) } });
}
