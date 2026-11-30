import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import pg from 'pg';
import { requireSafeTestDatabaseUrl } from '../tests/helpers/test-database.mjs';
const mode = process.argv[2] ?? 'legacy';
if (!['legacy','vitest','integration','postman-security','postman-cache'].includes(mode)) throw new Error('Unknown test mode');
const name = `library_test_${randomUUID().replaceAll('-', '')}`;
const source = new URL(process.env.DATABASE_URL);
const target = new URL(source); target.pathname = `/${name}`;
requireSafeTestDatabaseUrl(target.href);
const admin = new pg.Client({ connectionString: source.href });
let created = false;
try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`); created = true;
  const isolated = new pg.Client({ connectionString: target.href });
  try {
    await isolated.connect();
    for (const entry of (await readdir('prisma/migrations', { withFileTypes: true })).filter(x => x.isDirectory()).sort((a,b)=>a.name.localeCompare(b.name))) {
      await isolated.query(await readFile(`prisma/migrations/${entry.name}/migration.sql`, 'utf8'));
    }
  } finally { await isolated.end(); }
  const args = mode.startsWith('postman-') ? ['--import', './tests/setup.mjs', `scripts/run-${mode}.mjs`] : mode === 'vitest' || mode === 'integration' ? ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.integration.config.ts'] : ['--import', './tests/setup.mjs', '--test', ...(await readdir('tests')).filter(x=>x.endsWith('.test.mjs')).map(x=>`tests/${x}`)];
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: { ...process.env, NODE_ENV:'test', DATABASE_URL:target.href, TEST_DATABASE_URL:target.href } });
  process.exitCode = await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>resolve(code ?? 1));});
} finally {
  // Only the random database created by this invocation can be dropped.
  if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  await admin.end();
  if (created) console.log(`Disposed isolated test database ${name}`);
}
