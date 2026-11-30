Vitest unit tests use vitest.unit.config.ts and setup.ts. Run npm run test:unit; PostgreSQL and HTTP servers are not required. setup.ts rejects accidental Prisma imports. The legacy Node tests retain their separate disposable-database runner.

book-cache-key.test.ts: canonical order, URL encoding, empty queries, duplicate parameters, distinct values, Unicode and opaque keys.
validation.test.ts: strict book/auth schemas, normalization, partial updates, unknown-field rejection, password boundaries and invalid types.
jwt.test.ts: access roles/expiry, unique refresh tokens/expiry, separate signing keys, malformed/expired tokens and unsupported algorithms.
