import type { Channel, OrderStatus, Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { hashPassword } from '../src/modules/auth/password';

export const app = createApp();
export const API = '/api/v1';
export const PASSWORD = 'test-password-123';
export const CSRF = { 'X-Requested-With': 'nexus' } as const;

let passwordHash: string | undefined;

/** Removes all rows, children first, so each test file starts from an empty database. */
export async function resetDb() {
  await prisma.expense.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.product.deleteMany();
  await prisma.category.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.trafficDaily.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.workspaceMember.deleteMany();
  await prisma.session.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.user.deleteMany();
}

export async function createUser(email: string, name = 'Test User') {
  passwordHash ??= await hashPassword(PASSWORD);
  return prisma.user.create({ data: { email, name, passwordHash } });
}

export async function createWorkspace(
  name: string,
  members: Array<{ userId: string; role: Role }>,
  opts: { timezone?: string; currency?: string } = {},
) {
  const workspace = await prisma.workspace.create({
    data: { name, timezone: opts.timezone ?? 'UTC', currency: opts.currency ?? 'USD' },
  });
  await prisma.workspaceMember.createMany({ data: members.map((m) => ({ ...m, workspaceId: workspace.id })) });
  return workspace;
}

/** Returns a supertest agent that holds the session cookie of a signed-in user. */
export async function signIn(email: string) {
  const agent = request.agent(app);
  const res = await agent.post(`${API}/auth/login`).set(CSRF).send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`signIn failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

interface OrderSpec {
  reference?: string;
  date: string; // ISO instant
  status?: OrderStatus;
  channel?: Channel;
  customer?: string;
  lines: Array<{ product: string; category?: string; qty: number; price: string }>;
}

/** Inserts an order (creating category/product/customer on demand) and returns it. */
export async function createOrder(workspaceId: string, spec: OrderSpec) {
  const customerName = spec.customer ?? 'Casey Customer';
  const customer =
    (await prisma.customer.findFirst({ where: { workspaceId, name: customerName } })) ??
    (await prisma.customer.create({ data: { workspaceId, name: customerName } }));

  let subtotalCents = 0;
  const items = [];
  for (const line of spec.lines) {
    const categoryName = line.category ?? 'General';
    const category = await prisma.category.upsert({
      where: { workspaceId_name: { workspaceId, name: categoryName } },
      update: {},
      create: { workspaceId, name: categoryName },
    });
    const product =
      (await prisma.product.findFirst({ where: { workspaceId, name: line.product } })) ??
      (await prisma.product.create({
        data: { workspaceId, categoryId: category.id, name: line.product, unitPrice: line.price },
      }));
    const lineCents = Math.round(Number(line.price) * 100) * line.qty;
    subtotalCents += lineCents;
    items.push({
      productId: product.id,
      quantity: line.qty,
      unitPrice: line.price,
      lineTotal: (lineCents / 100).toFixed(2),
    });
  }

  return prisma.order.create({
    data: {
      workspaceId,
      customerId: customer.id,
      reference: spec.reference ?? `T-${randomUUID().slice(0, 8)}`,
      orderDate: new Date(spec.date),
      status: spec.status ?? 'completed',
      channel: spec.channel ?? 'online_store',
      currency: 'USD',
      subtotal: (subtotalCents / 100).toFixed(2),
      total: (subtotalCents / 100).toFixed(2),
      items: { create: items },
    },
  });
}
