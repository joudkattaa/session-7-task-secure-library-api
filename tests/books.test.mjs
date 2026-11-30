import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";

// Ephemeral keys keep test tokens independent of local application secrets.
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString("hex");
process.env.JWT_REFRESH_SECRET = randomBytes(48).toString("hex");
const { app } = await import("../dist/app.js");
const { prisma } = await import("../dist/lib/prisma.js");
const { bookListCache } = await import("../dist/lib/cache.js");
import express from "express";
import { errorHandler } from "../dist/middleware/error-handler.js";

let server;
let baseUrl;
let adminToken;
let userToken;
let userRefresh;
const accounts = [];
const books = new Set();
const password = randomBytes(24).toString("hex");
const email = `test-${randomUUID()}@example.test`;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (const role of ["USER", "ADMIN"]) {
    const accountEmail = role === "USER" ? email : `admin-${randomUUID()}@example.test`;
    const registered = await request("/api/auth/register", "POST", { name: "Test Account", email: accountEmail, password }, null);
    assert.equal(registered.status, 201);
    accounts.push(registered.body.data.id);
    if (role === "ADMIN") await prisma.user.update({ where: { id: registered.body.data.id }, data: { role: "ADMIN" } });
    const login = await request("/api/auth/login", "POST", { email: accountEmail, password }, null);
    assert.equal(login.status, 200);
    if (role === "ADMIN") adminToken = login.body.data.accessToken;
    else { userToken = login.body.data.accessToken; userRefresh = login.body.data.refreshToken; }
  }
});

after(async () => {
  await prisma.book.deleteMany({ where: { id: { in: [...books] } } });
  await prisma.user.deleteMany({ where: { id: { in: accounts } } });
  await prisma.$disconnect();
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
});

async function request(path, method = "GET", body, token = adminToken) {
  // CRUD regression fixtures require fresh lists; production invalidation is deferred to Step 3.
  if (method !== "GET") bookListCache.flushAll();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : null;
  if (method === "POST" && path === "/api/books" && response.status === 201) books.add(parsed.data.id);
  return { status: response.status, body: parsed };
}

const validBook = {
  title: "  The Hobbit  ", author: "J. R. R. Tolkien", genre: "Fantasy", available: true,
};

test("health remains available", async () => {
  assert.deepEqual(await request("/health"), { status: 200, body: { status: "ok" } });
});

test("all five CRUD endpoints use validated data and preserve partial updates", async () => {
  assert.equal((await request("/api/books")).status, 200);
  const created = await request("/api/books", "POST", validBook);
  assert.equal(created.status, 201);
  const book = created.body.data;
  assert.equal(typeof book.id, "string");
  assert.equal(book.title, "The Hobbit");
  assert.equal(book.available, true);
  assert.deepEqual((await request(`/api/books/${book.id}`)).body.data, book);
  assert.ok((await request("/api/books")).body.data.some((entry) => entry.id === book.id));

  const patched = await request(`/api/books/${book.id}`, "PATCH", {
    title: "  Updated title  ", available: false,
  });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.body.data, { ...book, title: "Updated title", available: false });
  assert.deepEqual((await request(`/api/books/${book.id}`)).body, patched.body);

  assert.deepEqual(await request(`/api/books/${book.id}`, "DELETE"), { status: 204, body: null });
  assert.equal((await request(`/api/books/${book.id}`)).status, 404);
  assert.ok(!(await request("/api/books")).body.data.some((entry) => books.has(entry.id)));
});

test("POST rejects missing, blank, wrongly typed, and unknown fields", async () => {
  for (const body of [
    {}, { ...validBook, title: "   " }, { ...validBook, author: "" },
    { ...validBook, genre: " " }, { ...validBook, available: "true" },
    { ...validBook, id: "client-id" }, null, [],
  ]) {
    const response = await request("/api/books", "POST", body);
    assert.equal(response.status, 400);
    assert.equal(typeof response.body.error.message, "string");
  }
  assert.ok(!(await request("/api/books")).body.data.some((entry) => books.has(entry.id)));
});

test("PATCH rejects empty, unknown, blank, and wrongly typed fields without changing storage", async () => {
  const { body: { data: book } } = await request("/api/books", "POST", validBook);
  for (const body of [{}, { unknown: true }, { title: " " }, { available: 0 }, { author: null }, []]) {
    const response = await request(`/api/books/${book.id}`, "PATCH", body);
    assert.equal(response.status, 400);
    assert.equal(typeof response.body.error.message, "string");
  }
  assert.deepEqual((await request(`/api/books/${book.id}`)).body.data, book);
  await request(`/api/books/${book.id}`, "DELETE");
});

test("GET, PATCH, and DELETE return consistent 404 errors for missing books", async () => {
  for (const method of ["GET", "PATCH", "DELETE"]) {
    const response = await request("/api/books/missing", method,
      method === "PATCH" ? { available: false } : undefined);
    assert.deepEqual(response, { status: 404, body: { error: { message: "Book not found" } } });
  }
});

test("malformed JSON, absent bodies, and unknown routes return JSON errors", async () => {
  const response = await fetch(`${baseUrl}/api/books`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` }, body: '{"title":',
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: { message: "Invalid JSON body" } });
  assert.equal((await request("/api/books", "POST")).status, 400);
  assert.equal((await request("/api/books/missing", "PATCH")).status, 400);
  assert.deepEqual(await request("/unknown"), {
    status: 404, body: { error: { message: "Route not found" } },
  });
});

test("PORT accepts valid values and rejects invalid values before startup", () => {
  for (const port of ["1", "3000", "65535", "0", "65536", "-1", "3.5", "abc", ""]) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e",
      'const { PORT } = await import("./dist/config/env.js"); console.log("PORT=" + PORT);',
    ], { env: { ...process.env, PORT: port }, encoding: "utf8" });
    if (["1", "3000", "65535"].includes(port)) {
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes(`PORT=${port}`));
    } else {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /PORT must be an integer between 1 and 65535/);
    }
  }
});

test("oversized JSON returns a consistent 413 error", async () => {
  const response = await request("/api/books", "POST", {
    ...validBook, title: "a".repeat(110_000),
  });
  assert.deepEqual(response, {
    status: 413, body: { error: { message: "Invalid request body" } },
  });
});

test("unexpected errors return 500 without exposing internal details", async () => {
  const failingApp = express();
  failingApp.get("/", () => { throw new Error("Internal test failure"); });
  failingApp.use(errorHandler);
  const failingServer = failingApp.listen(0, "127.0.0.1");
  await once(failingServer, "listening");
  try {
    const response = await fetch(`http://127.0.0.1:${failingServer.address().port}`);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: { message: "Internal server error" } });
  } finally {
    await new Promise((resolve, reject) => {
      failingServer.close((error) => error ? reject(error) : resolve());
      failingServer.closeAllConnections();
    });
  }
});

test("USER reads books but cannot mutate; visitors cannot access any book endpoint", async () => {
  const { body: { data: book } } = await request("/api/books", "POST", validBook);
  for (const path of ["/api/books", `/api/books/${book.id}`]) assert.equal((await request(path, "GET", undefined, userToken)).status, 200);
  for (const [method, path, body] of [
    ["GET", "/api/books"], ["GET", `/api/books/${book.id}`],
    ["POST", "/api/books", validBook], ["PATCH", `/api/books/${book.id}`, { available: false }], ["DELETE", `/api/books/${book.id}`],
  ]) {
    assert.equal((await request(path, method, body, null)).status, 401);
    if (method !== "GET") assert.equal((await request(path, method, body, userToken)).status, 403);
  }
  assert.equal((await request(`/api/books/${book.id}`)).body.data.available, true);
  await request(`/api/books/${book.id}`, "DELETE");
});

test("registration validates input, rejects escalation and duplicate email, and hashes passwords with Argon2id", async () => {
  for (const body of [
    { name: "Test", email, password, role: "ADMIN" },
    { name: "A", email, password }, { name: "Test", email: "invalid", password },
    { name: "Test", email, password: "short" }, { name: "Test", email, password: "a".repeat(129) },
  ]) assert.equal((await request("/api/auth/register", "POST", body, null)).status, 400);
  assert.equal((await request("/api/auth/register", "POST", { name: "Test", email: email.toUpperCase(), password }, null)).status, 409);
  const stored = await prisma.user.findUnique({ where: { email } });
  assert.match(stored.passwordHash, /^\$argon2id\$/);
  assert.notEqual(stored.passwordHash, password);
  assert.equal(await argon2.verify(stored.passwordHash, password), true);
  assert.equal(stored.role, "USER");
});

test("login rejects wrong credentials and responses do not disclose password hashes or signing secrets", async () => {
  for (const credentials of [{ email, password: "incorrect" }, { email: `absent-${randomUUID()}@example.test`, password }]) {
    const result = await request("/api/auth/login", "POST", credentials, null);
    assert.deepEqual(result, { status: 401, body: { error: { message: "Invalid credentials" } } });
  }
  const result = await request("/api/auth/login", "POST", { email, password }, null);
  assert.equal(result.status, 200);
  const serialized = JSON.stringify(result.body);
  for (const secret of [password, process.env.JWT_ACCESS_SECRET, process.env.JWT_REFRESH_SECRET, "$argon2id$"]) assert.equal(serialized.includes(secret), false);
  assert.deepEqual(Object.keys(result.body.data.user).sort(), ["email", "id", "name", "role"]);
  const claims = jwt.decode(result.body.data.accessToken);
  assert.equal(claims.exp - claims.iat, 15 * 60);
  const refreshClaims = jwt.decode(result.body.data.refreshToken);
  assert.equal(refreshClaims.exp - refreshClaims.iat, 7 * 24 * 60 * 60);
});

test("middleware rejects malformed, expired, wrong-type, wrong-role and wrong-algorithm JWTs", async () => {
  const secret = process.env.JWT_ACCESS_SECRET;
  const tokens = ["invalid", userRefresh,
    jwt.sign({ sub: accounts[0], role: "USER", type: "access", exp: 1 }, secret),
    jwt.sign({ sub: accounts[0], role: "ADMIN", type: "refresh" }, secret),
    jwt.sign({ sub: accounts[0], role: "OWNER", type: "access" }, secret),
    jwt.sign({ sub: accounts[0], role: "ADMIN", type: "access" }, secret, { algorithm: "HS384" }),
    jwt.sign({ sub: accounts[0], role: "ADMIN", type: "access" }, randomBytes(48).toString("hex")),
  ];
  for (const token of tokens) assert.equal((await request("/api/books", "GET", undefined, token)).status, 401);
});

test("refresh rotates stored hashes, rejects replay, and logout preserves access until expiration", async () => {
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: hash(userRefresh) } });
  assert.ok(stored);
  assert.notEqual(stored.tokenHash, userRefresh);
  const rotated = await request("/api/auth/refresh", "POST", { refreshToken: userRefresh }, null);
  assert.equal(rotated.status, 200);
  const { accessToken, refreshToken } = rotated.body.data;
  assert.notEqual(refreshToken, userRefresh);
  assert.equal(await prisma.refreshToken.findUnique({ where: { tokenHash: hash(userRefresh) } }), null);
  for (const token of [userRefresh, "invalid", userToken]) assert.equal((await request("/api/auth/refresh", "POST", { refreshToken: token }, null)).status, 401);
  assert.equal((await request("/api/books", "GET", undefined, accessToken)).status, 200);
  assert.equal((await request("/api/auth/logout", "POST", { refreshToken }, null)).status, 204);
  assert.equal((await request("/api/auth/logout", "POST", { refreshToken }, null)).status, 204);
  assert.equal((await request("/api/auth/refresh", "POST", { refreshToken }, null)).status, 401);
  assert.equal((await request("/api/books", "GET", undefined, accessToken)).status, 200);
});


test("warm list cache remains behind authentication and is shared by permitted readers", async () => {
  bookListCache.flushAll();
  assert.equal((await request('/api/books?cacheProbe=1', 'GET', undefined, userToken)).status, 200);
  const stats = { ...bookListCache.getStats() };
  assert.equal((await request('/api/books?cacheProbe=1', 'GET', undefined, adminToken)).status, 200);
  assert.equal(bookListCache.getStats().hits, stats.hits + 1);
  const hits = bookListCache.getStats().hits;
  assert.equal((await request('/api/books?cacheProbe=1', 'GET', undefined, null)).status, 401);
  assert.equal(bookListCache.getStats().hits, hits);
});


