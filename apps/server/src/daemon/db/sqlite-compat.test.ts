import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import Database from './sqlite-compat.js';

test('prepared SQL normalises no row, named bindings and blobs', () => {
  const db = new Database(':memory:', { timeout: 123 });
  try {
    assert.equal(db.pragma('busy_timeout', { simple: true }), 123);
    db.exec('CREATE TABLE records (id INTEGER PRIMARY KEY, payload BLOB)');
    const payload = Buffer.from([0, 255]);
    assert.equal(db.prepare('INSERT INTO records VALUES (@id, @payload)').run({ id: 8, payload }).changes, 1);
    const select = db.prepare('SELECT id, payload FROM records WHERE id = ?');
    assert.equal(select.get(9), undefined);
    assert.deepEqual(select.get(8), { id: 8, payload });
    assert.deepEqual(select.columns().map(({ name }) => name), ['id', 'payload']);
    assert.deepEqual([...select.bind(8).raw().iterate()], [[8, payload]]);
    assert.deepEqual(db.prepare('SELECT payload FROM records').pluck().all(), [payload]);
  } finally {
    db.close();
  }
  assert.equal(db.open, false);
});

test('reusing a query-plan statement leaves no cursor holding the schema', () => {
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE records (id INTEGER); CREATE INDEX records_id ON records (id)');
    const explain = db.prepare<{ detail: string }>('EXPLAIN QUERY PLAN SELECT id FROM records WHERE id = ?');
    assert.match(explain.all(1)[0]!.detail, /USING COVERING INDEX records_id/);
    assert.equal(db.inTransaction, false);
    db.exec('DROP INDEX records_id');
    assert.match(explain.all(2)[0]!.detail, /SCAN records/);
    db.exec('CREATE INDEX records_id ON records (id)');
    assert.match(explain.get(3)!.detail, /USING COVERING INDEX records_id/);
    db.exec('DROP INDEX records_id');
  } finally {
    db.close();
  }
});

test('transaction modes roll back and a backup opens read-only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sqlite-compat-'));
  const db = new Database(':memory:');
  const file = join(dir, "snapshot's.db");
  try {
    db.exec('CREATE TABLE records (id INTEGER PRIMARY KEY)');
    const insert = db.transaction((id: number) => {
      assert.equal(db.inTransaction, true);
      db.prepare('INSERT INTO records VALUES (?)').run(id);
      if (id === 4) throw new Error('rollback');
    });
    insert.deferred(1);
    insert.immediate(2);
    insert.exclusive(3);
    assert.throws(() => insert(4), /rollback/);
    assert.equal(db.inTransaction, false);
    assert.throws(() => new Database(file, { fileMustExist: true }), { code: 'SQLITE_CANTOPEN' });
    await db.backup(file);
    const copy = new Database(file, { readonly: true });
    try {
      assert.equal(copy.readonly, true);
      assert.deepEqual(copy.prepare('SELECT id FROM records ORDER BY id').pluck().all(), [1, 2, 3]);
    } finally {
      copy.close();
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('close releases the file even with statements still live', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sqlite-compat-close-'));
  try {
    const db = new Database(join(dir, 'live.db'));
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE records (id INTEGER)');
    const kept = db.prepare('SELECT id FROM records');
    kept.all();
    db.close();
    assert.deepEqual(readdirSync(dir), ['live.db']);
    assert.throws(() => kept.all());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
