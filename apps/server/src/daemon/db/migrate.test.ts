import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { migrateDatabase, MIGRATIONS_FOLDER } from './migrate.js';
import Database from './sqlite-compat.js';

test('the two baseline migrations apply cleanly twice', () => {
  const db = new Database(':memory:');
  try {
    migrateDatabase(db);
    migrateDatabase(db);
    const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, 'meta/_journal.json'), 'utf8'));
    assert.deepEqual(journal.entries.map((entry: { tag: string }) => entry.tag), ['0000_baseline', '0001_fts_and_triggers']);
    const expected = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }).map(({ hash }) => hash);
    assert.deepEqual(db.prepare('SELECT hash FROM __drizzle_migrations ORDER BY created_at').pluck().all(), expected);
    db.exec("UPDATE __drizzle_migrations SET hash = 'unrelated'");
    assert.throws(() => migrateDatabase(db), /unrelated migration history/);
  } finally {
    db.close();
  }
});
