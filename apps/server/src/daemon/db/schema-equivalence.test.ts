import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { snapshotSchema, type SchemaSnapshot } from '../../../tests/helpers/schema-snapshot.js';
import { migrateDatabase } from './migrate.js';
import Database from './sqlite-compat.js';

test('the baseline is equivalent to the entire full-boot reference, including FTS5', () => {
  const dir = mkdtempSync(join(tmpdir(), 's5-schema-'));
  const db = new Database(join(dir, 'timon.db'));
  try {
    migrateDatabase(db);
    const reference: SchemaSnapshot = JSON.parse(readFileSync(new URL('../../../tests/fixtures/schema/reference.json', import.meta.url), 'utf8'));
    const actual = snapshotSchema(db);
    assert.ok(actual.tables.__drizzle_migrations);
    delete actual.tables.__drizzle_migrations;
    actual.objects = actual.objects.filter(({ tbl_name }) => tbl_name !== '__drizzle_migrations');
    assert.equal(actual.objects.filter(({ type }) => type === 'table').length, 94);
    assert.equal(actual.objects.filter(({ type, name }) => type === 'table' && name !== 'sqlite_sequence').length, 93);
    assert.equal(actual.objects.filter(({ type }) => type === 'index').length, 193);
    assert.equal(actual.objects.filter(({ type, sql }) => type === 'index' && sql !== null).length, 118);
    assert.equal(actual.objects.filter(({ type }) => type === 'trigger').length, 9);
    assert.deepEqual(actual, reference);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
