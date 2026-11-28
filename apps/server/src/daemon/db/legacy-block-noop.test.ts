import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkRobotYardHome } from '../home-identity.js';
import { migrateDatabase } from './migrate.js';
import Database from './sqlite-compat.js';

const contents = (file: string) => {
  const db = new Database(file, { readonly: true });
  try { return db.prepare('SELECT * FROM sqlite_master ORDER BY type, name').all(); }
  finally { db.close(); }
};

test('the legacy initialisation block leaves the Drizzle schema unchanged', () => {
  const scratch = mkdtempSync(join(tmpdir(), 's5-legacy-noop-'));
  const home = join(scratch, 'home');
  try {
    checkRobotYardHome(home, true);
    const file = join(home, 'timon.db');
    const db = new Database(file);
    try { migrateDatabase(db); } finally { db.close(); }
    const before = contents(file);
    const child = spawnSync(process.execPath, ['-e', "const { db } = await import('./src/daemon/db.ts'); db.close()"], {
      cwd: fileURLToPath(new URL('../../..', import.meta.url)), encoding: 'utf8',
      env: { ...process.env, HOME: scratch, USERPROFILE: scratch, ROBOTYARD_HOME: home, TIMON_HOME: undefined, NODE_TEST_CONTEXT: undefined },
    });
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
    assert.deepEqual(contents(file), before);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
