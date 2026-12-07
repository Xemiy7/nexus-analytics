import type { ApiSuccess, WorkspaceSummaryDto } from '@nexus/shared';
import { Router } from 'express';
import { authOf } from '../../middleware/auth';
import { listWorkspacesForUser } from './workspaces.service';

export const workspacesRouter = Router();

workspacesRouter.get('/', async (req, res) => {
  const { user } = authOf(req);
  res.json({ data: await listWorkspacesForUser(user.id) } satisfies ApiSuccess<WorkspaceSummaryDto[]>);
});
