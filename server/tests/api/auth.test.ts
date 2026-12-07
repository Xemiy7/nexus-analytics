import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma';
import { API, app, createUser, CSRF, PASSWORD, resetDb, signIn } from '../helpers';

beforeAll(resetDb);

describe('health', () => {
  it('reports API and database status', async () => {
    const res = await request(app).get(`${API}/health`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', database: 'up' });
  });
});

describe('registration', () => {
  const body = { name: 'Nia Founder', email: 'Nia@Example.com', password: 'a-strong-pass-9', workspaceName: 'Nia Co' };

  it('creates the user, an owned workspace and a session', async () => {
    const res = await request(app).post(`${API}/auth/register`).set(CSRF).send(body);
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ name: 'Nia Founder', email: 'nia@example.com' });
    expect(res.body.data.workspaces).toEqual([expect.objectContaining({ name: 'Nia Co', role: 'owner' })]);
    const cookie = res.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/^nexus_sid=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it('never stores the plaintext password', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'nia@example.com' } });
    expect(user.passwordHash).not.toContain(body.password);
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('returns a generic error for an address that cannot be used', async () => {
    const res = await request(app).post(`${API}/auth/register`).set(CSRF).send(body);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_UNAVAILABLE');
    expect(res.body.error.message).not.toMatch(/already registered|exists/i);
  });

  it('validates input with field errors', async () => {
    const res = await request(app)
      .post(`${API}/auth/register`)
      .set(CSRF)
      .send({ name: '', email: 'bad', password: 'short', workspaceName: '' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fieldErrors)).toEqual(
      expect.arrayContaining(['name', 'email', 'password', 'workspaceName']),
    );
  });
});

describe('sign in / sign out', () => {
  beforeAll(async () => {
    await createUser('lee@example.com', 'Lee');
  });

  it('uses the same response for a wrong password and an unknown email', async () => {
    const wrong = await request(app)
      .post(`${API}/auth/login`)
      .set(CSRF)
      .send({ email: 'lee@example.com', password: 'nope' });
    const unknown = await request(app)
      .post(`${API}/auth/login`)
      .set(CSRF)
      .send({ email: 'ghost@example.com', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects disabled accounts with the same generic error', async () => {
    await createUser('disabled@example.com');
    await prisma.user.update({ where: { email: 'disabled@example.com' }, data: { status: 'disabled' } });
    const res = await request(app)
      .post(`${API}/auth/login`)
      .set(CSRF)
      .send({ email: 'disabled@example.com', password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('signs in, reads the session and signs out', async () => {
    const agent = await signIn('lee@example.com');
    const me = await agent.get(`${API}/auth/me`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('lee@example.com');

    expect((await agent.post(`${API}/auth/logout`).set(CSRF)).status).toBe(204);
    expect((await agent.get(`${API}/auth/me`)).status).toBe(401);
  });

  it('stores only a hash of the session token', async () => {
    const agent = request.agent(app);
    const res = await agent.post(`${API}/auth/login`).set(CSRF).send({ email: 'lee@example.com', password: PASSWORD });
    const token = /nexus_sid=([^;]+)/.exec(res.headers['set-cookie']?.[0] ?? '')?.[1] ?? '';
    const sessions = await prisma.session.findMany();
    expect(token.length).toBeGreaterThan(20);
    expect(sessions.some((s) => s.tokenHash === token)).toBe(false);
  });

  it('rejects expired sessions', async () => {
    const agent = await signIn('lee@example.com');
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await agent.get(`${API}/auth/me`)).status).toBe(401);
  });
});

describe('protection', () => {
  it('rejects unauthenticated requests to protected routes', async () => {
    for (const path of [
      '/auth/me',
      '/workspaces',
      '/dashboard/summary',
      '/reports/orders',
      '/exports/orders.csv',
      '/imports',
      '/settings/workspace',
    ]) {
      const res = await request(app).get(`${API}${path}`);
      expect(res.status, path).toBe(401);
    }
  });

  it('rejects state-changing requests without the CSRF header', async () => {
    const res = await request(app).post(`${API}/auth/login`).send({ email: 'lee@example.com', password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_REJECTED');
  });

  it('rejects state-changing requests from a foreign origin', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .set(CSRF)
      .set('Origin', 'https://evil.example')
      .send({ email: 'lee@example.com', password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it('returns the standard error shape for malformed JSON without leaking internals', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .set(CSRF)
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(JSON.stringify(res.body)).not.toMatch(/at \w+ \(|node_modules|SyntaxError/);
  });

  it('sets security headers', async () => {
    const res = await request(app).get(`${API}/health`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
