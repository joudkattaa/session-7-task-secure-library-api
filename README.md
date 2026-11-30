# Session 7 - Secure Your Library API

An Express and TypeScript REST API that extends Session 6's persistent library CRUD with authentication, role authorization, and renewable sessions. PostgreSQL stores books, users, and refresh token hashes through Prisma ORM 7 and its PostgreSQL adapter.

## Technologies and structure

Node.js (use a version supported by the installed Prisma 7 release, such as Node 24 LTS), TypeScript, Express 5, PostgreSQL, Prisma 7, Zod, Argon2, jsonwebtoken, dotenv, and Postman. Routes delegate to controllers and services; middleware handles authentication, request logging, and centralized JSON errors. Prisma models are `Book`, `User`, and `RefreshToken`.

## Install and run

```sh
npm ci
```

Create a local PostgreSQL database named `library_secure_db`. Copy `.env.example` to `.env` and replace the database credentials. Set both JWT secrets before starting:

```dotenv
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/library_secure_db?schema=public"
PORT=3000
JWT_ACCESS_SECRET=<independently-generated-random-secret>
JWT_REFRESH_SECRET=<different-independently-generated-random-secret>
```

Generate each secret separately with the following command and paste the outputs into your local `.env`:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Both secrets must contain at least 32 characters and must differ; startup rejects invalid configuration. Do not commit `.env`, credentials, or issued tokens. Token lifetimes are currently fixed in `src/lib/jwt.ts`, rather than environment variables. `PORT` defaults to 3000 and must be between 1 and 65535.

### Database and Prisma 7

`prisma7.config.ts` loads dotenv, locates `prisma/schema.prisma` and `prisma/migrations`, and supplies the migration datasource URL. This custom filename must be passed explicitly. Runtime database access uses `PrismaPg` in `src/lib/prisma.ts`.

```sh
npx prisma migrate dev --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
npm run typecheck
npm run build
npm run dev
```

Committed migrations create books first, then users, roles, and refresh tokens. Prisma Client is generated into `src/generated/prisma` (ignored by Git); generate it before building a fresh checkout. For an existing deployment, apply committed migrations with `npx prisma migrate deploy --config prisma7.config.ts` instead of development migrations.

The API listens at `http://localhost:3000` by default. Use `npm run build` followed by `npm start` to run compiled code. `GET /health` returns `{ "status": "ok" }`.

## Authentication and sessions

- **Register:** POST `/api/auth/register` with `name`, `email`, and `password`. Names are trimmed and require at least two characters. Emails are trimmed and normalized to lowercase. Passwords require 8-128 characters. Registration returns a public user object and always assigns `USER`; strict validation rejects a submitted `role` field with 400. Duplicate email returns 409, including a database uniqueness conflict.
- **Password hashing:** Argon2id produces `passwordHash`; login uses `argon2.verify`. Plaintext passwords and hashes are excluded from public user responses.
- **Login:** POST `/api/auth/login` with `email` and `password`. Success returns `{ "data": { "accessToken": "...", "refreshToken": "...", "user": { "id": "...", "name": "...", "email": "...", "role": "USER" } } }`. Unknown email or incorrect password returns 401 with `Invalid credentials`.
- **Access token:** HS256 JWT valid for 15 minutes, containing `sub`, `role`, and `type: "access"`. Send `Authorization: Bearer <accessToken>` on all book requests.
- **Refresh token:** Separately signed HS256 JWT valid for seven days, containing `sub`, `type: "refresh"`, and a random `jti`. Only its SHA-256 hash is persisted, along with user ID and expiry.
- **Rotation:** POST `/api/auth/refresh` with `{ "refreshToken": "..." }`. Signature, type, subject, stored hash, and expiry are checked. A transaction consumes the old stored token and creates a replacement, returning a new access/refresh pair. Reusing the old refresh token returns 401. Clients must replace their saved pair after success.
- **Logout:** POST `/api/auth/logout` with the refresh token. Its stored hash is deleted; the response is 204 even if already absent. That refresh token can no longer renew the session. Logout affects the supplied refresh token only; issued access tokens remain valid until expiry. Reuse rejection does not revoke every other session belonging to the user.
- **Middleware:** `authenticate` verifies the access JWT, restricts the algorithm to HS256, validates token type, subject, and role, then populates `req.user`. Missing, invalid, or expired credentials return 401. `requireAdmin` rejects an authenticated USER with 403. Roles in existing access tokens remain unchanged until a new token is issued or the token expires.

### Provision an ADMIN locally

There is no public role-management or ADMIN-registration endpoint. Register a separate account normally, then use a trusted database administrator workflow to promote that account. For local testing, open:

```sh
npx prisma studio --config prisma7.config.ts
```

In the `User` table, locate the intended account by its normalized email, change its role to `ADMIN`, and save. Log in again to obtain an access token carrying the new role. Set that account's credentials only in local Postman variables.

## API endpoints

Success responses use `{ "data": ... }`, except `/health` and empty 204 responses. Errors use `{ "error": { "message": "..." } }`; Zod validation errors also include `details`. Invalid request bodies return 400, unknown routes return 404, and unexpected failures return a generic 500.

| Method | Endpoint | Access | Success | Request body / behavior |
| --- | --- | --- | --- | --- |
| GET | `/health` | Public | 200 | Server health |
| POST | `/api/auth/register` | Public | 201 | `name`, `email`, `password`; returns public user |
| POST | `/api/auth/login` | Public | 200 | `email`, `password`; returns token pair and user |
| POST | `/api/auth/refresh` | Refresh token in body | 200 | `refreshToken`; returns replacement pair |
| POST | `/api/auth/logout` | Refresh token in body | 204 | `refreshToken`; removes stored hash |
| GET | `/api/books` | USER / ADMIN | 200 | List books |
| GET | `/api/books/:id` | USER / ADMIN | 200 | Read book; 404 if absent |
| POST | `/api/books` | ADMIN | 201 | `title`, `author`, `genre`, `available` |
| PATCH | `/api/books/:id` | ADMIN | 200 | At least one book field; 404 if absent |
| DELETE | `/api/books/:id` | ADMIN | 204 | Delete book; 404 if absent |

Book IDs are server-generated UUID strings. Title, author, and genre must be nonempty trimmed strings; available must be a boolean. Creation requires all four fields. Unknown body fields are rejected.

| Book operation | Visitor | USER | ADMIN |
| --- | --- | --- | --- |
| List / read | 401 | Allowed | Allowed |
| Create | 401 | 403 | Allowed |
| Update | 401 | 403 | Allowed |
| Delete | 401 | 403 | Allowed |

## Postman collection and manual verification

Import `postman/secure-library-api.postman_collection.json`. No existing collection was present in this checkout; this collection supplies the Session 7 scenarios.

1. Start the API against a local test database and provision a separate ADMIN as above.
2. Set collection variables `baseUrl`, `adminEmail`, and `adminPassword` locally. Leave USER credentials empty to generate a fresh email and password during registration, or supply your own test values. Avoid environment variables with the same names because they override collection values.
3. Run the entire collection once, in saved order, using Collection Runner. Requests save returned tokens, user ID, book ID, and the previous refresh token into collection variables. ADMIN creates the test book before USER permission checks and deletes it afterward.
4. For another full run, clear `userEmail` and `userPassword` to create a new USER. Reusing the registered email intentionally makes the initial registration return 409. Test users remain in the database; remove them through your trusted local database workflow when finished.
5. Before exporting or sharing, clear all passwords, emails identifying real accounts, IDs, and runtime token variables. The committed collection contains empty credential/token values and deliberately invalid test strings only.

Every request asserts its expected HTTP status. Additional assertions check the registered role, absence of a password hash, login roles, updated availability, and changed refresh token. These assertions support repeatable checks; they are not an exhaustive security audit.

The developer reports successful manual Postman testing of the implementation. No exported run report or screenshots were supplied, so the table records the acceptance criteria for reproducing those checks rather than claiming this newly prepared collection was executed.

| Scenario | Expected result |
| --- | --- |
| Register / login | 201 USER without password hash / 200 with token pair |
| Duplicate email | 409 |
| Register with `role: ADMIN` | 400 |
| Wrong password | 401 |
| Visitor requests to all five book endpoints | 401 |
| Invalid access token | 401 |
| USER list / read | 200 |
| USER create / update / delete | 403 |
| ADMIN create / list / read / update / delete | 201 / 200 / 200 / 200 / 204 |
| Read deleted book | 404 |
| Refresh and use replacement access token | 200 / 200 |
| Reuse previous refresh token after rotation | 401 |
| Logout / refresh after logout | 204 / 401 |

### Automated tests and executed results (2026-11-28)

`npm test` builds the project and runs `tests/books.test.mjs` against the PostgreSQL database configured by `DATABASE_URL`. Apply migrations first and use a local test database. The suite starts its own HTTP server, generates ephemeral signing keys and random credentials, registers USER and ADMIN fixtures, promotes only its own ADMIN fixture through Prisma, and removes its own accounts, refresh tokens, and books afterward. Existing books are preserved; an empty database is not required.

Executed successfully on 2026-11-28: `npm run typecheck`, `npm run build`, and `npm test` (14 tests passed, zero failed or skipped). Coverage retains CRUD, partial updates, body validation, 404, malformed/oversized JSON, PORT validation, and generic 500 responses. Added checks cover guest denial, USER read-only access, ADMIN CRUD, registration validation and role escalation, duplicate email, incorrect login credentials, Argon2id storage, safe login responses, JWT lifetime and invalid/expired/type/role/algorithm/signature rejection, refresh token hash storage and rotation, replay rejection, idempotent logout, and continued access-token validity after logout. The printed `Internal test failure` stack is deliberately generated by the passing generic-500 test.

The collection JSON, embedded JavaScript syntax, variable references, and empty saved credentials were checked separately. The new Postman collection itself has not been executed here. Automated tests do not establish fresh-database migration success, restart persistence, or an exhaustive security audit.

## AI usage and verification

ChatGPT assisted the project workflow with Prisma configuration, migration setup, PostgreSQL troubleshooting, asynchronous CRUD refactoring, and testing/documentation suggestions. In this documentation update, AI reviewed the authentication implementation and prepared the README, environment example, and Postman collection against the source code.

Verify AI suggestions against actual route definitions, Zod schemas, Prisma models, middleware, and service behavior. Run TypeScript checks and build, apply migrations in the intended test database, and inspect Postman status codes and response bodies. Check rotation by submitting the old token after renewal and logout by attempting renewal after logout. Confirm persistence by restarting the server and retrieving an existing book with a valid access token. Record observed results separately from expected outcomes; do not treat generated assertions or documentation as evidence of an executed test.

Author: Joud Kattaa - Session 7 Backend Development Assignment.

## Backend security (Session 8)

Books remain shared: authenticated USER and ADMIN accounts can read; only ADMIN can create, patch or delete. Registration cannot assign roles. Refresh token rotation verifies the token subject against its stored owner and consumes each token once. No schema changes or database migration are required; continue using `library_secure_db`.

Set `CORS_ORIGINS` to comma-separated trusted frontend origins. Unlisted browser origins receive 403; requests without Origin remain available to Postman and server clients. Credentialed CORS is enabled. Helmet supplies security headers. API requests are limited per IP to 100/minute and login additionally to 5/15 minutes, returning JSON 429 and rate limit headers. The default memory store is per process; multiple instances require a shared store. Proxy trust is disabled: configure it only for a known deployment proxy before deploying behind one.

Login and refresh preserve JSON tokens and also set a seven-day HttpOnly refresh cookie scoped to `/api/auth`, with SameSite=Strict. Production always sets Secure; use HTTPS. Local HTTP development can use `COOKIE_SECURE=false`. Cookie refresh takes precedence over JSON input. Obtain a CSRF token from `GET /api/auth/csrf` and send its returned value in `X-CSRF-Token` on unsafe requests carrying the refresh cookie (including logout). The CSRF cookie is also HttpOnly. Logout clears both cookies. Bearer/JSON clients without cookies retain the original flow; disable Postman's cookie jar for legacy body-token scenarios. Authentication responses are not cached.

Run `npm run typecheck`, `npm run build`, and `npm test`. Tests create uniquely named accounts/books in the existing database and clean up only their own records. Rate limit checks should run in an isolated app process so their counters do not affect CRUD checks.

### Dependency audit and executable Postman checks

The three high audit entries were one Effect ReDoS advisory propagated through `@prisma/config` and `prisma`. A scoped override pins Effect to patched 3.22.5, preserving Prisma 7.10.1. Keep this override until upstream Prisma adopts a patched release. No force fix or database migration was used.

The Session 8 security folder now executes exact status assertions, including 100/minute API and 5/15-minute login boundaries, CORS, Helmet, Secure/HttpOnly/SameSite cookies, CSRF rejection/acceptance and USER/ADMIN permissions. The fixture runner starts a fresh server, creates unique accounts, and removes its records afterward. It sets Secure cookies explicitly and sends Cookie headers to exercise server checks over local HTTP; browser HTTPS cookie transport is outside this runner.

Newman is intentionally external: its current dependency tree has unresolved advisories. Install it into an isolated temporary tooling directory, set `NEWMAN_PATH` to that directory's `node_modules/newman`, then run `npm run build` and `node scripts/run-postman-security.mjs`. Do not add Newman to the application's dependencies. Regenerate the security folder with `node scripts/update-security-collection.mjs` when editing its source cases.

Validation: Postman/Newman 120 requests, 123 assertions, zero failures; automated suite 15 tests. Temporary fixture credentials are generated in memory and are not exported.

### Session 8 Topic 2 — Step 1: cache integration

Installed `node-cache` and configured the reusable `bookListCache` instance in `src/lib/cache.ts`. Following the instructor's `ticket-list-cache.ts` configuration, it uses cloned values, a bounded key count, and periodic expiry checks. `CACHE_TTL_SECONDS` defaults to 60 and `CACHE_MAX_KEYS` to 500; both must be positive integers. The cleanup interval is half the TTL (minimum one second).

This step only prepares the cache infrastructure. Book endpoints still read PostgreSQL directly; cache-aside, list keys, invalidation and response caching are deferred. No authentication data or book data is stored in the cache by the application. Memory is local to each process and is lost on restart.

Reference: https://github.com/yassin-nashar/Core-Istanbul-Backend-Course/tree/Session-8/session-08-support-ticket-api-cache

### Session 8 Topic 2 — Step 2: cache-aside book lists

`getBooks` checks the configured `node-cache` instance first and queries PostgreSQL only on a miss, caching successful list results. Empty lists are cacheable; database failures are not cached, and cache failures fall back to database reads. Keys hash normalized query parameters: parameter names are sorted, repeated-value order is preserved, and different values use separate keys. Query parameters retain their previous behavior (no filtering or pagination is introduced).

Authentication still executes before list access. USER and ADMIN share the same library catalogue, so keys need no user scope; no credentials, JWTs, cookies, or user records are cached. Individual book reads and mutations continue to use PostgreSQL directly.

Step 3 now invalidates all cached list queries after successful mutations. CRUD regression fixtures exercise production invalidation without test-only cache clearing. Cache tests verify database call counts for hits/misses, query separation, clone isolation, failure fallback, and authenticated access to a warm cache.


### Session 8 Topic 2 — Step 3: TTL and invalidation

The configurable `CACHE_TTL_SECONDS` default remains 60 seconds. After PostgreSQL successfully creates, updates or deletes a book, the service clears the dedicated book-list cache, including every query variant. Failed mutations leave cached lists intact. A generation counter prevents list reads already in progress from repopulating the cache after invalidation; a subsequent request reloads from PostgreSQL. An already-running request may still return its pre-mutation snapshot.

Tests advance the clock past the configured TTL and verify a new database read. Separate create/update/delete tests warm multiple keys, verify failed-write behavior, then confirm successful invalidation and fresh database results. Existing HTTP CRUD tests now run without fixture-driven cache clearing. Invalidation is local to this process, matching the existing in-memory cache architecture; external database writes and other server processes rely on TTL expiry. Step 4 is not included.

### Session 8 Topic 2 — Step 4: secure caching

Book routes authenticate before the controller can read the in-memory cache; create, update and delete still require ADMIN. USER and ADMIN see the identical shared catalogue, so sharing list entries is safe. There are no user-private cached endpoints. If future responses differ by owner, tenant, role or permission, authorize first and scope keys to those boundaries before adding caching.

Only the explicit book fields `id`, `title`, `author`, `genre`, and `available` are selected and projected into cached lists. User records, credentials, password hashes, cookies and authentication tokens are never added to the list cache. Query keys remain hashed, bounded in count, and independent of Authorization and Cookie headers. Book and auth routes send `Cache-Control: no-store` (including denied requests) so browser/proxy caches cannot bypass server checks; server-side list caching remains enabled. Existing CSRF bootstrap already sends no-store.

`tests/cache-security.test.mjs` verifies shared hits across two USER identities and ADMIN; rejection of absent, malformed, expired, wrong-role and wrong-type JWTs without cache access; all three USER mutation denials; explicit data projection; and auth route exclusion. TTL, invalidation, CRUD, database configuration and previous security controls are preserved. Step 5 is not included.

### Session 8 Topic 2 — Step 5: final verification

Reviewed the instructor's `src/services/ticket-list-cache.ts` and `ticket.service.ts` on the Session-8 branch. The Library adaptation retains node-cache TTL, max-key bounds, cloning, canonical query keys, cache-aside reads and post-mutation clearing. Unlike owner-scoped tickets, books are an identical shared catalogue for authenticated USER/ADMIN readers; no owner filtering or user-specific keys are needed. Query variants have distinct keys but do not introduce filtering. The library also guards against stale in-flight cache refills and explicitly projects safe book fields.

Verification results:

| Requirement | Evidence | Result |
| --- | --- | --- |
| 1. Integration | Configured node-cache, 60-second default TTL, key limit and cloning; typecheck/build | Pass |
| 2. Cache-aside | Database call-count tests; Postman cache-counter observations for MISS/HIT and reordered/different queries | Pass |
| 3. TTL/invalidation | Clock-driven configured TTL test; real Postman expiry; multiple query keys cleared after create/update/delete; fresh responses; failed writes and concurrent refill tests | Pass |
| 4. Secure caching | Two USER identities and ADMIN share permitted books; warm cache rejects invalid JWTs; USER mutations denied; allowlisted payload excludes sensitive fields | Pass |
| 5. Verification | 23 automated tests; caching Postman 14 requests/19 assertions plus direct hit/miss/invalidation observations; Topic 1 Postman 120 requests/123 assertions; npm audit zero vulnerabilities | Pass |

The Topic 1 checks cover CORS, Helmet, Secure/HttpOnly/SameSite cookie attributes, CSRF rejection/acceptance, USER/ADMIN permissions and HTTP 429 boundaries. Automated regressions additionally cover Argon2 password hashing, registration escalation rejection, JWT validation, refresh rotation/replay rejection, logout and CRUD.

Reproduce the caching Postman folder with `node scripts/update-cache-collection.mjs`, build, and run `node scripts/run-postman-cache.mjs` with `NEWMAN_PATH` pointing to isolated external Newman tooling (as described above). The runner uses unique temporary database fixtures and a fresh app process. It overrides TTL to two seconds only in its own process and waits 2.1 seconds before the expiry request; the application default remains 60. It observes cache counters directly without adding public debug routes or production response headers. In the Postman UI, adjust the TTL delay to match your server configuration. Run Topic 1 separately with `scripts/run-postman-security.mjs` so rate counters are isolated.

Limitations remain: in-memory invalidation is per process, external database writes rely on TTL, and server cookie-attribute checks over local HTTP do not verify browser HTTPS transport. Newman remains external because its dependency tree has advisories; the application dependency audit is clean. No schema, database URL, runtime caching behavior, or course topics beyond verification changed in Step 5.

### Slide 34 — automated testing Step 1: setup only

Reviewed the instructor's testing reference (`session-08-support-ticket-api-testing`): Vitest configuration, test setup and package scripts. Installed Vitest, Supertest and Supertest types as development dependencies. Existing 23 Node test cases are preserved, with only a shared safety-setup import added to each file; no new unit, integration, security or caching cases are introduced.

`npm test` runs `test:legacy` followed by `test:vitest`. Each invocation creates a unique `library_test_<32 hex>` database on the configured PostgreSQL server, applies the existing SQL migrations there, passes that URL to child tests, then drops only the database created by that invocation. It requires CREATE DATABASE permission and fails rather than falling back to the application database. The normal `.env` DATABASE_URL and library_secure_db remain unchanged. Abrupt process termination may leave an isolated test database for manual cleanup; it cannot redirect cleanup to library_secure_db.

`tests/setup.mjs` enforces a disposable test URL, sets NODE_ENV=test, ephemeral JWT secrets and deterministic security/cache settings. Direct test-file invocation without TEST_DATABASE_URL fails before loading the application. Never manually point TEST_DATABASE_URL to an existing database: the supported scripts provision disposable databases automatically. Existing records are isolated from test writes, rather than relying only on fixture cleanup.

Vitest uses Node, explicit future `tests/unit/**/*.test.ts` and `tests/integration/**/*.test.ts` discovery, shared setup, mock restoration and sequential files. It deliberately excludes legacy Node-runner files. An empty Vitest suite succeeds for setup Step 1; this means configuration loaded, not that new Vitest cases ran. `tsconfig.test.json` adds test/config typechecking without changing production build output. Supertest installation was smoke-checked against an ephemeral Express fixture. Typecheck/build pass and all 23 existing tests pass in isolated PostgreSQL. No frontend or production application code changed.

### Slide 34 — Step 2: isolated unit testing

Following the instructor's separate `vitest.unit.config.ts` approach, `npm run test:unit` (also `test:vitest`) runs 49 Vitest cases without PostgreSQL or an HTTP server. A dedicated environment supplies test-only signing secrets and a nonconnecting database URL; setup rejects accidental Prisma imports. No app or server is imported. `npm test` runs these unit cases and then the unchanged 23 legacy cases through the disposable database runner.

Coverage includes canonical/query-specific cache keys (including encoding, duplicates, Unicode and empty inputs); book and authentication schema normalization, strictness, missing/invalid fields and password boundaries; and isolated JWT utility behavior for roles, lifetimes, refresh uniqueness, malformed/expired tokens, key separation and algorithm restrictions. All 49 unit cases and 23 legacy cases pass; typecheck and build pass. Production behavior, models, database settings and frontend files are unchanged. No Step 3 integration tests were added.

### Slide 34 — Step 3: API integration tests

Reviewed the instructor's `vitest.integration.config.ts` and adapted its sequential integration discovery, database guard and shared setup. Added 10 real API integration cases in `tests/integration/api.test.ts` using Vitest/Supertest and actual Prisma/PostgreSQL interactions. They verify registration normalization/storage, successful login/token persistence, duplicate/invalid auth requests, full book CRUD and response bodies, invalid writes leaving storage unchanged, and missing-resource 404 responses for GET/PATCH/DELETE.

Run `npm run test:integration`. The existing disposable-database runner creates a unique database, applies migrations, supplies the guarded test URL, and removes only that generated database after execution. No mocks replace the API or database. Integration configuration fails without a safe TEST_DATABASE_URL. Normal library_secure_db settings, Prisma models and application code are unchanged. Dedicated security/caching expansions remain for Step 4.

`npm test` now runs unit, legacy and integration suites. Verified: 49 unit cases + 23 legacy cases + 10 integration cases = 82 passing; typecheck and build pass. No frontend files were changed.

### Slide 34 — Step 4: security and caching integration coverage

Added nine focused Vitest/Supertest cases, preserving the previous 82 tests. Rather than duplicating schema/JWT utility permutations or basic CRUD, the new cases exercise security middleware and cache/database behavior through real API routes in the existing disposable-database runner.

`tests/integration/security.test.ts` adds six cases: warm-cache missing/invalid/expired JWT rejection without cache access; USER mutation denial and successful ADMIN mutation; stored refresh-token ownership mismatch rejection followed by owner-preserving rotation/replay rejection; trusted credentialed CORS, denied origin and preflight plus Helmet headers; Secure/HttpOnly/Strict cookies, missing/wrong/valid CSRF, logout and sensitive-data exclusion from cached lists; and exact login/API rate-limit boundaries. Secure cookies are explicitly sent over Supertest's local HTTP transport to test server behavior; this does not simulate browser HTTPS enforcement. Refresh tokens are bearer credentials: ownership means the signed subject must match the stored owner, not that presenting a second access token changes ownership. Books remain a shared catalogue and no private user endpoint is introduced.

`tests/integration/caching.test.ts` adds three cases: canonical hits/query-specific misses with a call-through Prisma spy; configured TTL expiry reloading a direct PostgreSQL change (Date.now advanced while sockets remain real); and multi-key create/update/delete invalidation with subsequent responses checked against PostgreSQL. Production TTL and security limits are unchanged. Rate-limit checks use fresh general counters and account for the single login earlier in that isolated test file.

Validation: typecheck and build pass; 49 unit + 23 legacy + 19 integration cases = 91 passing. All database writes target the runner-created disposable database, never library_secure_db. No production, model, database configuration or frontend files changed. Step 5 is not included.

### Slide 34 — Step 5: final run and review

Compared the completed setup and scripts with the instructor's testing reference. We retain the 23 Node-runner regressions alongside isolated Vitest unit tests and guarded Vitest/Supertest integration tests. Unlike the reference's optional integration command, `npm test` always executes every suite; unavailable PostgreSQL fails the run rather than silently skipping integration coverage.

| Slide 34 requirement | Final evidence | Result |
| --- | --- | --- |
| 1. Testing setup | Vitest/Supertest installed; independent unit config; guarded disposable PostgreSQL runner | Pass |
| 2. Unit testing | 49 cases across 3 files: cache keys, validation, JWT utilities, with no database/server | Pass |
| 3. Integration testing | Original 10 API/PostgreSQL cases retained: registration/login, CRUD, invalid inputs and missing resources | Pass |
| 4. Security and caching | 9 additional integration cases plus existing regressions cover JWT/roles, refresh ownership, headers/CORS, cookies/CSRF, limits, cache keys/hits/misses/TTL/invalidation/freshness and safe payloads | Pass |
| 5. Run and review | 91/91 automated cases; typecheck/build; audit clean; both Postman folders passed; cleanup verified | Pass |

Final execution: 49 unit + 23 legacy + 19 integration cases passed, with no skipped/TODO/focused tests found. All 11 automated test files are discovered by their respective runners (3 unit, 5 legacy, 3 integration). Default Vitest now reuses the unit configuration instead of the stale setup-only config that permitted empty discovery. No assertions were weakened and no existing cases removed. The logged `Internal test failure` is the deliberate error-handler fixture, whose assertion passes.

Security Postman: 120 requests / 123 assertions, zero failures. Caching Postman: 14 requests / 19 assertions, zero failures; direct cache hit/miss/invalidation observations also passed. Postman runners now require the same guarded setup as automated tests, and the disposable runner supports separate Postman modes. This fixes the previous possibility of running Postman fixtures against the application database. All four generated verification databases were independently confirmed absent after cleanup. No library_secure_db records were modified.

Reproduction (PowerShell, project root):

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd audit --json --fetch-retries=0 --fetch-timeout=15000
# Install test tooling outside the project dependency tree:
npm.cmd install --prefix "$env:TEMP/library-api-newman" newman --no-audit
$env:NEWMAN_PATH = Join-Path $env:TEMP 'library-api-newman/node_modules/newman'
npm.cmd run test:postman:security
npm.cmd run test:postman:cache
```

Use the wrapper commands above instead of invoking Postman scripts directly; direct invocation without a disposable TEST_DATABASE_URL now fails before loading application code. PostgreSQL must be running and the configured role must have CREATE DATABASE permission. Unit-only checks remain available with `npm run test:unit`. Test-only configuration does not change normal application DATABASE_URL or production defaults.

Remaining limits: this is targeted behavioral coverage, not an exhaustive penetration test or measured line-coverage guarantee. Cookie tests exercise attributes and CSRF over local HTTP, not browser HTTPS enforcement. In-memory invalidation is process-local; external writes rely on TTL. Abrupt termination can leave an isolated database for cleanup. Newman is external tooling with upstream dependency advisories and emits an fs.F_OK deprecation warning on this Node version; the project audit reports zero vulnerabilities. No frontend, production source, Prisma models or database configuration changed. Topic 3 has not started.

### Topic 3 — Slide 46 Step 4: separate Neon configuration

Paste the full Neon PostgreSQL connection string into **`.env.neon`**, variable **`DATABASE_URL`**, between its quotes. Keep Neon's supplied connection parameters. `.env.neon` is ignored by Git; `.env.neon.example` is the credential-free template. The existing `.env` and its local `library_secure_db` connection remain unchanged. Prisma config and the PostgreSQL adapter already read `DATABASE_URL`, so no schema or application changes are required.

Neon is opt-in: when ready to run the API against Neon, build normally and start with `node --env-file=.env.neon dist/server.js`. Node loads the selected connection before dotenv reads `.env`; other existing settings still come from `.env`. A pre-existing shell DATABASE_URL takes precedence over Node's env-file, so clear that shell variable if selecting this file. Do not start until the URL is populated and the database schema is prepared in a later authorized step. Normal `npm run dev` / `npm start` continue to use local configuration. Do not run the test database provisioning scripts with Neon selected.

No migrations, database connections, or schema changes were performed in this configuration step. Do not paste credentials into tracked examples or documentation.

### Topic 3 — Slide 46 Step 6: Neon connection verification

Explicitly parsed `.env.neon` and assigned its DATABASE_URL before importing the built API; validated the Neon hostname without printing connection credentials. Started the existing Express API on an ephemeral loopback port and confirmed a direct Neon `SELECT 1`. Two unique UUID-marked temporary accounts were registered; only the generated admin fixture was promoted for CRUD verification.

Observed HTTP results: health 200; both registrations 201; USER and ADMIN login 200; missing JWT 401; authenticated list 200; USER create 403; ADMIN book create 201; USER retrieval 200; ADMIN update 200; refreshed list 200; ADMIN delete 204; deleted book retrieval 404. Creation, update and deletion were independently checked with direct Neon queries.

Cleanup removed only this invocation's UUID-marked account emails/book marker and recorded book ID; refresh rows were removed by the existing user cascade. Sorted table-data fingerprints before/after matched for Neon and the local library_secure_db, including migration history. The local .env byte hash was unchanged. The temporary API was stopped and the one-off verification script removed. No migrations, resets, broad destructive tests or frontend changes were run.

Both `.env` and `.env.neon` are excluded from Git; only the blank `.env.neon.example` is tracked. The PostgreSQL driver emitted an advisory about future sslmode semantics; current connection verification succeeded without changing the supplied URL. Verification used loopback HTTP, not public HTTPS or deployment. No Render deployment was started.

### Render deployment preparation (not deployed)

Repository: https://github.com/joudkattaa/session-7-task-secure-library-api — branch `main`. Root directory: repository root (leave Render Root Directory blank). Runtime: Node; `.node-version` pins the locally verified 24.13.0 release. Build: `npm ci --include=dev && npx prisma generate && npm run build`. Start: `npm start`. Health path: `/health` (process liveness; not a database readiness probe). The server uses Render's PORT and binds on all interfaces by default. Prisma Client generation is required because generated files are intentionally ignored. No migration or test database provisioning belongs in the build command; the existing Neon migrations are already applied.

Set these in Render's environment dashboard, never in tracked files: DATABASE_URL (the full Neon URL with its supplied SSL options); JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (different random values, each at least 32 characters); NODE_ENV=production; COOKIE_SECURE=true; CORS_ORIGINS (comma-separated trusted frontend origins); TRUST_PROXY_HOPS=1 for the intended single-hop proxy path; CACHE_TTL_SECONDS=60; CACHE_MAX_KEYS=500. Let Render supply PORT. Do not set TEST_DATABASE_URL or upload .env/.env.neon. NODE_VERSION can override .node-version if deliberately chosen. Preserve the intended proxy topology and verify client-IP behavior after deployment before adding further proxies; never set blanket trust proxy=true. Default TRUST_PROXY_HOPS=0 preserves local behavior.

Cookies remain SameSite=Strict: bearer access-token clients work across trusted origins, but cross-site browser cookie refresh requires a same-site frontend/API arrangement or a separate reviewed cookie-policy change. In-memory cache and rate counters are per process; use one instance for existing semantics. Do not run destructive tests against Neon. Disable automatic deployment if connecting this repository before deployment is authorized. No Render service is created by these preparation steps.

### Topic 3 — Slide 47 Step 7: public HTTPS verification

Public API: **https://secure-library-api.onrender.com**. Verified with isolated Newman runs over HTTPS using normal TLS verification, unique UUID-marked records and two temporary accounts. No existing ADMIN credentials were needed: only the temporary account registered by this run was promoted through the guarded Neon connection, then authenticated through the normal login endpoint. Never paste administrator passwords or JWT secrets into chat, tracked collections or README. For future existing-account verification, use local ignored environment files or Postman Vault rather than exported collection values.

| Public check | Observed HTTP status |
| --- | --- |
| Health | 200 |
| USER and temporary ADMIN registration | 201 each |
| USER and ADMIN login | 200 each |
| Missing/invalid JWT | 401 each |
| Authenticated shared list | 200 |
| CSRF bootstrap | 200 |
| Missing/wrong CSRF on cookie refresh | 403 each |
| Valid CSRF refresh rotation | 200 |
| Previous refresh replay | 401 |
| Rotated access JWT | 200 |
| USER book creation/update/deletion | 403 each |
| ADMIN book creation/update/deletion | 201 / 200 / 204 |
| USER retrieval and list after creation | 200 each |
| Identical list repeated as ADMIN | 200 |
| Fresh list after update/deletion | 200 each |
| Deleted book retrieval | 404 |
| Trusted CORS origin | 200 |
| Untrusted CORS origin | 403 |
| Cookie logout | 204 |
| Refresh after logout | 401 |
| Read-only rate-header probe without JWT | 401 |

All 30 scoped workflow requests passed their Newman HTTP assertions and additional in-memory checks; one further read-only Newman probe passed two assertions, confirming RateLimit and RateLimit-Policy headers. Verified trusted credentialed CORS, Helmet nosniff/CSP, no-store authentication responses, and Secure/HttpOnly/SameSite=Strict cookies. Refresh tokens changed on rotation, replay was rejected, and logout invalidated the rotated refresh token. Credential values were kept in memory and not printed or exported.

Direct Neon reads confirmed deployed account registration and book creation/update persistence. CRUD and cleanup were restricted to this invocation's exact generated IDs/UUID marker. Both temporary accounts and any remaining temporary books were removed; account deletion cascaded only their refresh tokens. Zero matching account/book fixtures remained after cleanup. No resets, migrations, disposable database provisioning, destructive regression suites, local database writes or frontend changes were performed. The one-off verification scripts were removed.

Repeated identical queries and fresh list content after create/update/delete passed; this demonstrates externally visible freshness and consistent shared responses. Actual cache hit/miss counters and TTL are not exposed publicly, so those internals cannot be proven over HTTPS alone; existing local integration coverage verifies them. Rate-limit headers were verified without deliberately exhausting the deployed service's limits. The runner allowed 45 seconds per request and up to three health attempts for free-tier cold starts; health succeeded without retry in this run. Public browser HTTPS cookie transport and multi-instance behavior are not simulated by Newman. Newman/pg emitted dependency deprecation/future SSL-mode warnings, without failing verification.
