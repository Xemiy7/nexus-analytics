import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { prisma } from '../../src/lib/prisma';
import { API, app, createUser, createWorkspace, CSRF, PASSWORD, resetDb, signIn } from '../helpers';

let owner: TestAgent;
let admin: TestAgent;
let analyst: TestAgent;
let wsId: string;
const memberIds: Record<string, string> = {};

beforeAll(async () => {
  await resetDb();
  const o = await createUser('owner@example.com', 'Olive Owner');
  const ad = await createUser('admin@example.com', 'Adam Admin');
  const an = await createUser('analyst@example.com', 'Ana Analyst');
  const an2 = await createUser('analyst2@example.com', 'Andy Analyst');
  const ws = await createWorkspace('Settings Co', [
    { userId: o.id, role: 'owner' },
    { userId: ad.id, role: 'admin' },
    { userId: an.id, role: 'analyst' },
    { userId: an2.id, role: 'analyst' },
  ]);
  wsId = ws.id;
  for (const m of await prisma.workspaceMember.findMany({ where: { workspaceId: ws.id }, include: { user: true } })) {
    memberIds[m.user.email] = m.id;
  }
  owner = await signIn('owner@example.com');
  admin = await signIn('admin@example.com');
  analyst = await signIn('analyst@example.com');
});

const ws = (agent: TestAgent) => ({
  get: (path: string) => agent.get(`${API}${path}`).set('X-Workspace-Id', wsId),
  patch: (path: string, body: object) => agent.patch(`${API}${path}`).set(CSRF).set('X-Workspace-Id', wsId).send(body),
  del: (path: string) => agent.delete(`${API}${path}`).set(CSRF).set('X-Workspace-Id', wsId),
});

describe('workspace settings', () => {
  it('can be read by every member', async () => {
    const res = await ws(analyst).get('/settings/workspace');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Settings Co', currency: 'USD', timezone: 'UTC' });
  });

  it('cannot be changed by an analyst (enforced on the server)', async () => {
    const res = await ws(analyst).patch('/settings/workspace', { name: 'Analyst Was Here' });
    expect(res.status).toBe(403);
  });

  it('can be changed by an admin, with validation and an audit entry', async () => {
    const res = await ws(admin).patch('/settings/workspace', {
      name: 'Renamed Co',
      currency: 'EUR',
      timezone: 'Europe/Berlin',
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Renamed Co', currency: 'EUR', timezone: 'Europe/Berlin' });
    expect(await prisma.auditLog.count({ where: { workspaceId: wsId, action: 'workspace.updated' } })).toBe(1);

    const bad = await ws(admin).patch('/settings/workspace', { timezone: 'Not/AZone', currency: 'BTC' });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fieldErrors)).toEqual(expect.arrayContaining(['timezone', 'currency']));
  });
});

describe('members', () => {
  it('lists members with roles, owner first', async () => {
    const res = await ws(analyst).get('/settings/members');
    expect(res.body.data[0]).toMatchObject({ role: 'owner', name: 'Olive Owner' });
    expect(res.body.data).toHaveLength(4);
    expect(res.body.data.find((m: { isCurrentUser: boolean }) => m.isCurrentUser).email).toBe('analyst@example.com');
  });

  it('only lets the owner change roles', async () => {
    expect(
      (await ws(admin).patch(`/settings/members/${memberIds['analyst@example.com']}`, { role: 'admin' })).status,
    ).toBe(403);
    expect(
      (await ws(analyst).patch(`/settings/members/${memberIds['analyst2@example.com']}`, { role: 'admin' })).status,
    ).toBe(403);

    const res = await ws(owner).patch(`/settings/members/${memberIds['analyst2@example.com']}`, { role: 'admin' });
    expect(res.status).toBe(200);
    expect(res.body.data.find((m: { email: string }) => m.email === 'analyst2@example.com').role).toBe('admin');
    await ws(owner).patch(`/settings/members/${memberIds['analyst2@example.com']}`, { role: 'analyst' });
  });

  it('never allows granting ownership or changing the owner', async () => {
    expect(
      (await ws(owner).patch(`/settings/members/${memberIds['admin@example.com']}`, { role: 'owner' })).status,
    ).toBe(400);
    expect((await ws(admin).del(`/settings/members/${memberIds['owner@example.com']}`)).status).toBe(403);
    expect(
      (await ws(owner).patch(`/settings/members/${memberIds['owner@example.com']}`, { role: 'analyst' })).status,
    ).toBe(400);
  });

  it('lets admins remove analysts but not other admins', async () => {
    await ws(owner).patch(`/settings/members/${memberIds['analyst2@example.com']}`, { role: 'admin' });
    expect((await ws(admin).del(`/settings/members/${memberIds['analyst2@example.com']}`)).status).toBe(403);
    await ws(owner).patch(`/settings/members/${memberIds['analyst2@example.com']}`, { role: 'analyst' });

    expect((await ws(admin).del(`/settings/members/${memberIds['analyst2@example.com']}`)).status).toBe(204);
    expect(await prisma.workspaceMember.count({ where: { id: memberIds['analyst2@example.com'] } })).toBe(0);
  });

  it('removed members lose access immediately', async () => {
    const removed = await signIn('analyst2@example.com').catch(() => null);
    expect(removed).not.toBeNull();
    const res = await removed!.get(`${API}/dashboard/summary`).set('X-Workspace-Id', wsId);
    expect(res.status).toBe(404);
  });
});

describe('profile', () => {
  it('updates the display name', async () => {
    const res = await analyst.patch(`${API}/settings/profile`).set(CSRF).send({ name: '  Ana Renamed ' });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Ana Renamed');
  });

  it('rejects a wrong current password', async () => {
    const res = await analyst
      .post(`${API}/settings/profile/password`)
      .set(CSRF)
      .send({ currentPassword: 'not-it-123', newPassword: 'brand-new-pass-1' });
    expect(res.status).toBe(400);
    expect(res.body.error.fieldErrors.currentPassword).toBeDefined();
  });

  it('changes the password and signs out other sessions', async () => {
    const otherDevice = await signIn('analyst@example.com');
    const res = await analyst
      .post(`${API}/settings/profile/password`)
      .set(CSRF)
      .send({ currentPassword: PASSWORD, newPassword: 'brand-new-pass-1' });
    expect(res.status).toBe(204);

    expect((await analyst.get(`${API}/auth/me`)).status).toBe(200);
    expect((await otherDevice.get(`${API}/auth/me`)).status).toBe(401);

    const oldLogin = await request(app)
      .post(`${API}/auth/login`)
      .set(CSRF)
      .send({ email: 'analyst@example.com', password: PASSWORD });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app)
      .post(`${API}/auth/login`)
      .set(CSRF)
      .send({ email: 'analyst@example.com', password: 'brand-new-pass-1' });
    expect(newLogin.status).toBe(200);
  });
});
