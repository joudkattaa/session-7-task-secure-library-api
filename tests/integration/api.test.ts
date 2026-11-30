import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID, createHash } from 'node:crypto';
import { app } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { bookListCache } from '../../src/lib/cache.js';

const password = 'Integration-password-123!';
const email = `integration-${randomUUID()}@example.test`;
let token: string;
let userId: string;
const bookIds = new Set<string>();

beforeAll(async () => {
  const account = await request(app).post('/api/auth/register').send({ name: 'CRUD Admin', email: `admin-${email}`, password }).expect(201);
  await prisma.user.update({ where: { id: account.body.data.id }, data: { role: 'ADMIN' } });
  const login = await request(app).post('/api/auth/login').send({ email: `admin-${email}`, password }).expect(200);
  token = login.body.data.accessToken;
});
afterAll(async () => {
  // The outer runner owns and drops the entire disposable database, even on failure.
  bookListCache.flushAll(); bookListCache.close(); await prisma.$disconnect();
});
const authenticated = () => request(app);
const validBook = { title: ' Integration Book ', author: ' Test Author ', genre: ' Fiction ', available: true };

describe('registration and login with real PostgreSQL', () => {
  it('registers a normalized USER and persists the account', async () => {
    const response = await request(app).post('/api/auth/register').send({ name: ' Reader ', email: email.toUpperCase(), password }).expect(201);
    userId = response.body.data.id;
    expect(response.body.data).toMatchObject({ id: expect.any(String), name: 'Reader', email, role: 'USER', createdAt: expect.any(String) });
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(stored).toMatchObject({ name: 'Reader', email, role: 'USER' });
  });
  it('logs in and persists a refresh token for the registered account', async () => {
    const response = await request(app).post('/api/auth/login').send({ email, password }).expect(200);
    expect(response.body.data).toMatchObject({ accessToken: expect.any(String), refreshToken: expect.any(String), user: { id: userId, email, name: 'Reader', role: 'USER' } });
    const tokenHash = createHash('sha256').update(response.body.data.refreshToken).digest('hex');
    expect(await prisma.refreshToken.findUnique({ where: { tokenHash } })).toMatchObject({ userId });
  });
  it('returns 409 for a duplicate registration without inserting another user', async () => {
    const count = await prisma.user.count();
    const response = await request(app).post('/api/auth/register').send({ name: 'Duplicate', email, password }).expect(409);
    expect(response.body).toEqual({ error: { message: 'Email already exists' } });
    expect(await prisma.user.count()).toBe(count);
  });
  it('rejects invalid registration and login inputs without inserting records', async () => {
    const count = await prisma.user.count();
    for (const path of ['/api/auth/register', '/api/auth/login']) {
      const response = await request(app).post(path).send({ email: 'invalid', password: '' }).expect(400);
      expect(response.body.error).toMatchObject({ message: 'Validation failed', details: expect.any(Array) });
    }
    expect(await prisma.user.count()).toBe(count);
  });
});

describe('book CRUD with real PostgreSQL', () => {
  it('creates, retrieves, updates and deletes a persisted book', async () => {
    const created = await authenticated().post('/api/books').auth(token, { type: 'bearer' }).send(validBook).expect(201);
    const book = created.body.data; bookIds.add(book.id);
    expect(book).toEqual({ id: expect.any(String), title: 'Integration Book', author: 'Test Author', genre: 'Fiction', available: true });
    expect(await prisma.book.findUnique({ where: { id: book.id } })).toEqual(book);
    expect((await authenticated().get(`/api/books/${book.id}`).auth(token, { type: 'bearer' }).expect(200)).body).toEqual({ data: book });
    expect((await authenticated().get('/api/books').auth(token, { type: 'bearer' }).expect(200)).body.data).toContainEqual(book);
    const updated = await authenticated().patch(`/api/books/${book.id}`).auth(token, { type: 'bearer' }).send({ title: 'Updated', available: false }).expect(200);
    expect(updated.body.data).toEqual({ ...book, title: 'Updated', available: false });
    expect(await prisma.book.findUnique({ where: { id: book.id } })).toEqual(updated.body.data);
    expect((await authenticated().get(`/api/books/${book.id}`).auth(token, { type: 'bearer' }).expect(200)).body).toEqual(updated.body);
    const removed = await authenticated().delete(`/api/books/${book.id}`).auth(token, { type: 'bearer' }).expect(204);
    expect(removed.text).toBe(''); expect(await prisma.book.findUnique({ where: { id: book.id } })).toBeNull();
  });
  it('rejects invalid creation without inserting a book', async () => {
    const count = await prisma.book.count();
    for (const input of [{}, { ...validBook, title: ' ' }, { ...validBook, available: 'yes' }, { ...validBook, unknown: true }]) {
      const response = await authenticated().post('/api/books').auth(token, { type: 'bearer' }).send(input).expect(400);
      expect(response.body.error.message).toBe('Validation failed');
    }
    expect(await prisma.book.count()).toBe(count);
  });
  it('rejects invalid updates without changing stored data', async () => {
    const response = await authenticated().post('/api/books').auth(token, { type: 'bearer' }).send(validBook).expect(201);
    const book = response.body.data; bookIds.add(book.id);
    for (const input of [{}, { title: ' ' }, { available: 'false' }]) {
      const invalid = await authenticated().patch(`/api/books/${book.id}`).auth(token, { type: 'bearer' }).send(input).expect(400);
      expect(invalid.body.error.message).toBe('Validation failed');
      expect(await prisma.book.findUnique({ where: { id: book.id } })).toEqual(book);
    }
  });
  it.each(['get', 'patch', 'delete'] as const)('returns 404 for nonexistent book on %s', async method => {
    const count = await prisma.book.count();
    const operation = authenticated()[method](`/api/books/${randomUUID()}`).auth(token, { type: 'bearer' });
    const response = await (method === 'patch' ? operation.send({ available: false }) : operation).expect(404);
    expect(response.body).toEqual({ error: { message: 'Book not found' } });
    expect(await prisma.book.count()).toBe(count);
  });
});
