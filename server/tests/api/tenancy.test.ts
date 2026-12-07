import { beforeAll, describe, expect, it } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { prisma } from '../../src/lib/prisma';
import { API, createOrder, createUser, createWorkspace, CSRF, resetDb, signIn } from '../helpers';

/**
 * Workspace isolation: a member of workspace A must not be able to read or modify workspace B
 * by changing an ID in a header, path or query parameter.
 */
let alice: TestAgent;
let wsA: { id: string };
let wsB: { id: string };
let orderB: { id: string; reference: string };
let categoryB: { id: string };

beforeAll(async () => {
  await resetDb();
  const a = await createUser('alice@example.com', 'Alice');
  const b = await createUser('bob@example.com', 'Bob');
  wsA = await createWorkspace('A Corp', [{ userId: a.id, role: 'owner' }]);
  wsB = await createWorkspace('B Corp', [{ userId: b.id, role: 'owner' }]);
  await createOrder(wsA.id, {
    date: new Date().toISOString(),
    lines: [{ product: 'A thing', qty: 1, price: '10.00' }],
  });
  orderB = await createOrder(wsB.id, {
    reference: 'SECRET-B',
    date: new Date().toISOString(),
    customer: 'Bob Customer',
    lines: [{ product: 'B secret', category: 'B Category', qty: 1, price: '999.00' }],
  });
  categoryB = await prisma.category.findFirstOrThrow({ where: { workspaceId: wsB.id } });
  alice = await signIn('alice@example.com');
});

describe('workspace isolation', () => {
  it('lists only the workspaces the user belongs to', async () => {
    const res = await alice.get(`${API}/workspaces`);
    expect(res.body.data.map((w: { id: string }) => w.id)).toEqual([wsA.id]);
  });

  it.each([
    '/dashboard/summary',
    '/dashboard/revenue-trend',
    '/dashboard/breakdowns',
    '/reports/orders',
    '/reports/categories',
    '/exports/orders.csv',
    '/imports',
    '/settings/workspace',
    '/settings/members',
  ])('returns 404 for GET %s with another workspace id', async (path) => {
    const res = await alice.get(`${API}${path}`).set('X-Workspace-Id', wsB.id);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('SECRET-B');
  });

  it('cannot modify another workspace', async () => {
    const res = await alice
      .patch(`${API}/settings/workspace`)
      .set(CSRF)
      .set('X-Workspace-Id', wsB.id)
      .send({ name: 'Pwned' });
    expect(res.status).toBe(404);
    expect((await prisma.workspace.findUniqueOrThrow({ where: { id: wsB.id } })).name).toBe('B Corp');
  });

  it('cannot remove members of another workspace through its own workspace header', async () => {
    const bobMember = await prisma.workspaceMember.findFirstOrThrow({ where: { workspaceId: wsB.id } });
    const res = await alice.delete(`${API}/settings/members/${bobMember.id}`).set(CSRF).set('X-Workspace-Id', wsA.id);
    expect(res.status).toBe(404);
    expect(await prisma.workspaceMember.count({ where: { id: bobMember.id } })).toBe(1);
  });

  it('never returns foreign records through filters', async () => {
    const res = await alice
      .get(`${API}/reports/orders`)
      .query({ categoryId: categoryB.id, q: 'SECRET' })
      .set('X-Workspace-Id', wsA.id);
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(0);

    const csv = await alice.get(`${API}/exports/orders.csv`).query({ q: 'SECRET' }).set('X-Workspace-Id', wsA.id);
    expect(csv.text).not.toContain(orderB.reference);
  });

  it('cannot read or confirm another workspace import job by id', async () => {
    const bob = await prisma.user.findUniqueOrThrow({ where: { email: 'bob@example.com' } });
    const job = await prisma.importJob.create({
      data: {
        workspaceId: wsB.id,
        userId: bob.id,
        filename: 'b.csv',
        fileHash: 'b'.repeat(64),
        status: 'previewed',
        totalRows: 1,
        acceptedRows: 1,
        rejectedRows: 0,
        payload: [],
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    expect((await alice.get(`${API}/imports/${job.id}`).set('X-Workspace-Id', wsA.id)).status).toBe(404);
    const confirm = await alice
      .post(`${API}/imports/confirm`)
      .set(CSRF)
      .set('X-Workspace-Id', wsA.id)
      .send({ importId: job.id });
    expect(confirm.status).toBe(404);
  });

  it('requires the workspace header on workspace-scoped routes', async () => {
    const res = await alice.get(`${API}/dashboard/summary`);
    expect(res.status).toBe(400);
  });
});
