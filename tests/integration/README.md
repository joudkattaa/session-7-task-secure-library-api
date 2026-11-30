Integration tests run with npm run test:integration through scripts/run-tests.mjs. The runner provisions and migrates a random disposable PostgreSQL database, then drops only that database after the child process exits. Do not run against library_secure_db. CREATE DATABASE permission is required.

api.test.ts contains 10 Vitest/Supertest cases: registration persistence and normalization; login and refresh-token persistence; duplicate registration; invalid auth input; full book CRUD with database assertions; invalid creation; invalid updates; and GET/PATCH/DELETE of nonexistent books. The suite uses real Express routes and Prisma/PostgreSQL without mocks. An ADMIN fixture is registered, promoted only inside the disposable database and logged in through the API. Requests do not retain cookies, preserving the existing bearer-token flow.

Dedicated security and caching expansions are deferred to Step 4. Existing regression suites remain intact.
