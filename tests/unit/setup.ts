import { vi } from 'vitest';
// Fail immediately if an isolated utility test accidentally imports database code.
vi.mock('../../src/lib/prisma.js', () => {
  throw new Error('Unit tests must not import Prisma; use the isolated integration runner instead');
});
