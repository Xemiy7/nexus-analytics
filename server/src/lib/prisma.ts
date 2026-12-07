import { PrismaClient } from '@prisma/client';
import { isProduction } from '../config/env';

/** Single Prisma client per process (reused across hot reloads in development). */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProduction ? ['error'] : ['warn', 'error'],
  });

if (!isProduction) globalForPrisma.prisma = prisma;
