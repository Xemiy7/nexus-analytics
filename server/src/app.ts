import type { ApiSuccess, HealthDto } from '@nexus/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { authenticate, requireWorkspace } from './middleware/auth';
import { csrfProtection } from './middleware/csrf';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { apiLimiter } from './middleware/rateLimit';
import { authRouter } from './modules/auth/auth.routes';
import { accountingRouter } from './modules/accounting/accounting.routes';
import { catalogRouter } from './modules/catalog/catalog.routes';
import { expensesRouter } from './modules/expenses/expenses.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { importsRouter } from './modules/imports/imports.routes';
import { ordersRouter } from './modules/orders/orders.routes';
import { exportsRouter, reportsRouter } from './modules/reports/reports.routes';
import { settingsRouter } from './modules/settings/settings.routes';
import { workspacesRouter } from './modules/workspaces/workspaces.routes';

const VERSION = process.env.npm_package_version ?? '0.1.0';
const startedAt = Date.now();

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    pinoHttp<IncomingMessage, ServerResponse, never>({
      logger,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Bodies are never logged; headers are redacted by the logger configuration.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: req.url }),
      },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CLIENT_ORIGIN.includes(origin)),
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-Requested-With', 'X-Workspace-Id'],
      exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = Router();
  api.use(apiLimiter);
  api.use(csrfProtection(env.CLIENT_ORIGIN));

  api.get('/health', async (_req, res) => {
    let database: HealthDto['database'] = 'up';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'down';
    }
    const body: HealthDto = {
      status: database === 'up' ? 'ok' : 'degraded',
      database,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      version: VERSION,
      timestamp: new Date().toISOString(),
    };
    res.status(database === 'up' ? 200 : 503).json({ data: body } satisfies ApiSuccess<HealthDto>);
  });

  api.use('/auth', authRouter);
  api.use('/workspaces', authenticate, workspacesRouter);
  api.use('/settings', authenticate, settingsRouter);
  api.use('/dashboard', authenticate, requireWorkspace, dashboardRouter);
  api.use('/reports', authenticate, requireWorkspace, reportsRouter);
  api.use('/exports', authenticate, requireWorkspace, exportsRouter);
  api.use('/imports', authenticate, requireWorkspace, importsRouter);
  api.use('/orders', authenticate, requireWorkspace, ordersRouter);
  api.use('/catalog', authenticate, requireWorkspace, catalogRouter);
  api.use('/expenses', authenticate, requireWorkspace, expensesRouter);
  api.use('/accounting', authenticate, requireWorkspace, accountingRouter);
  api.use(notFoundHandler);

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
