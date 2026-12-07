import type { Currency, WorkspaceSummaryDto } from '@nexus/shared';
import { prisma } from '../../lib/prisma';

export async function listWorkspacesForUser(userId: string): Promise<WorkspaceSummaryDto[]> {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId },
    include: { workspace: true },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
  });
  return memberships.map((m) => ({
    id: m.workspace.id,
    name: m.workspace.name,
    role: m.role,
    currency: m.workspace.currency as Currency,
    timezone: m.workspace.timezone,
    isDemo: m.workspace.isDemo,
  }));
}
