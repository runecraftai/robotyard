import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { packageRoot } from '../package-root.js';
import Database from './sqlite-compat.js';

export const MIGRATIONS_FOLDER = join(packageRoot(), 'drizzle');
export const DEFAULT_DATABASE_FILE = join(MIGRATIONS_FOLDER, '../../../.data/robotyard.db');

/** Run the baseline using the handle that owns the daemon's database. */
export function migrateDatabase(db: Database): void {
  const config = { migrationsFolder: MIGRATIONS_FOLDER };
  const journal = db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get('__drizzle_migrations');
  if (journal) {
    const expected = readMigrationFiles(config).map((m) => m.hash);
    const current = db.prepare<string>('SELECT hash FROM __drizzle_migrations ORDER BY created_at').pluck().all();
    if (current.some((hash, i) => expected[i] !== hash)) {
      throw new Error(`RobotYard refuses an unrelated migration history in ${db.name}`);
    }
  } else if (db.prepare("SELECT 1 FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
    throw new Error(`RobotYard refuses a database without its migration history: ${db.name}`);
  }
  migrate(drizzle(db.native), config);
}

if (import.meta.main) {
  const databaseFile = process.env.DATABASE_FILE ?? DEFAULT_DATABASE_FILE;
  mkdirSync(dirname(databaseFile), { recursive: true });
  const db = new Database(databaseFile);
  try {
    migrateDatabase(db);
  } finally {
    db.close();
  }
  console.log(`migrated ${databaseFile}`);
}
