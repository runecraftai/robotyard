import { Database as BunDatabase, type Statement as BunStatement } from 'bun:sqlite';
import { existsSync } from 'node:fs';

/**
 * The S5 replacement for `better-sqlite3`: the same surface the daemon already
 * uses, on `bun:sqlite`.
 *
 * The three documented differences (S5 F8) are normalised here so that no query
 * site changes with the runtime:
 *
 * - `get()` with no row returns `undefined`, not `null`;
 * - a BLOB column returns a `Buffer`, not a `Uint8Array`;
 * - named parameters bind from a plain object (`strict` on the driver).
 *
 * `pluck()`, `raw()`, `bind()`, `columns()`, `pragma(source, { simple })` and
 * `backup(dest)` exist only on `better-sqlite3`, so they are implemented here on
 * top of what `bun:sqlite` provides. Nothing else is added.
 */

export interface SqliteOptions {
  readonly?: boolean;
  fileMustExist?: boolean;
  timeout?: number;
}

/** The instance type, and the statement type, under the names the daemon reads. */
export type DatabaseInstance = Database;
export type SqliteStatement<Result = unknown> = Statement<Result>;

type BindParameters = Record<string, unknown> | readonly unknown[];
type Row = Record<string, unknown> | unknown[];

const DEFAULT_BUSY_TIMEOUT_MS = 5000;

/** A BLOB arrives as `Uint8Array` and must leave as `Buffer`, as it did before. */
function normaliseValue(value: unknown): unknown {
  if (value instanceof Uint8Array && !Buffer.isBuffer(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  return value;
}

function normaliseRow(row: Row | null | undefined): Row | undefined {
  if (row == null) return undefined;
  if (Array.isArray(row)) return row.map(normaliseValue);
  for (const key of Object.keys(row)) row[key] = normaliseValue(row[key]);
  return row;
}

/** `better-sqlite3` binds `true`/`false` as `1`/`0`; `bun:sqlite` refuses a boolean. */
function normaliseArgument(value: unknown): unknown {
  if (typeof value === 'boolean') return value ? 1 : 0;
  return normaliseValue(value);
}

function normaliseArguments(args: readonly unknown[]): unknown[] {
  if (args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !Array.isArray(args[0])
    && !(args[0] instanceof Uint8Array)) {
    const named: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(args[0] as Record<string, unknown>)) named[key] = normaliseArgument(value);
    return [named as unknown as unknown];
  }
  return args.map(normaliseArgument);
}

export class Statement<Result = unknown> {
  #statement: BunStatement | undefined;
  #prepareAgain: (() => BunStatement) | undefined;
  #bound: unknown[] | undefined;
  #safeIntegers: boolean | undefined;
  #pluck = false;
  #raw = false;

  constructor(statement: BunStatement, source: string, prepareAgain?: () => BunStatement) {
    this.#statement = statement;
    this.#prepareAgain = prepareAgain;
    this.source = source;
  }

  readonly source: string;

  #use<T>(fn: (statement: BunStatement) => T): T {
    if (!this.#prepareAgain) return fn(this.#statement!);
    const statement = this.#statement ?? this.#prepareAgain();
    this.#statement = undefined;
    try {
      if (this.#safeIntegers !== undefined) statement.safeIntegers(this.#safeIntegers);
      return fn(statement);
    } finally {
      statement.finalize();
    }
  }

  get reader(): boolean {
    return this.#use((statement) => statement.columnNames.length > 0);
  }

  get database(): Database {
    throw new Error('sqlite-compat: Statement.database is not used by the daemon');
  }

  pluck(enabled = true): this {
    this.#pluck = enabled;
    return this;
  }

  raw(enabled = true): this {
    this.#raw = enabled;
    return this;
  }

  expand(_enabled = true): this {
    return this;
  }

  safeIntegers(enabled = true): this {
    if (this.#prepareAgain) this.#safeIntegers = enabled;
    else this.#statement!.safeIntegers(enabled);
    return this;
  }

  columns(): { name: string; column: string | null; table: string | null; database: string | null; type: string | null }[] {
    return this.#use((statement) => statement.columnNames.map((name) => ({ name, column: name, table: null, database: null, type: null })));
  }

  bind(...parameters: unknown[]): this {
    this.#bound = normaliseArguments(parameters);
    return this;
  }

  #args(parameters: readonly unknown[]): unknown[] {
    return this.#bound ?? normaliseArguments(parameters);
  }

  run(...parameters: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
    const result = this.#use((statement) => statement.run(...this.#args(parameters)));
    return { changes: Number(result.changes ?? 0), lastInsertRowid: result.lastInsertRowid ?? 0 };
  }

  get(...parameters: unknown[]): Result | undefined {
    const args = this.#args(parameters);
    return this.#use((statement) => {
      if (this.#pluck || this.#raw) {
        const row = statement.values(...args)[0];
        return (row ? (this.#pluck ? normaliseValue(row[0]) : row.map(normaliseValue)) : undefined) as Result | undefined;
      }
      return normaliseRow(statement.get(...args)) as Result | undefined;
    });
  }

  all(...parameters: unknown[]): Result[] {
    const args = this.#args(parameters);
    return this.#use((statement) => {
      if (this.#pluck || this.#raw) {
        return statement.values(...args).map((row) => (this.#pluck ? normaliseValue(row[0]) : row.map(normaliseValue)) as Result);
      }
      return statement.all(...args).map((row) => normaliseRow(row) as Result);
    });
  }

  *iterate(...parameters: unknown[]): IterableIterator<Result> {
    yield* this.all(...parameters);
  }
}

/** The shape `bun:sqlite`'s `transaction()` returns, which we forward unchanged. */
export interface Transaction<F extends (...args: never[]) => unknown> {
  (...args: Parameters<F>): ReturnType<F>;
  deferred(...args: Parameters<F>): ReturnType<F>;
  immediate(...args: Parameters<F>): ReturnType<F>;
  exclusive(...args: Parameters<F>): ReturnType<F>;
  readonly database: Database;
}

export class Database {
  /** The `bun:sqlite` handle itself; the Drizzle migrator takes it directly. */
  readonly native: BunDatabase;
  readonly name: string;
  readonly readonly: boolean;
  readonly memory: boolean;

  // `close()` must release the file as `better-sqlite3` did: with one statement still live,
  // `bun:sqlite` keeps the database open and leaves `-wal`/`-shm` behind. Weak, so that a
  // statement a caller drops is still collected.
  readonly #statements = new Set<WeakRef<BunStatement>>();
  readonly #collected = new FinalizationRegistry<WeakRef<BunStatement>>((ref) => this.#statements.delete(ref));

  constructor(file: string, options: SqliteOptions = {}) {
    const readonly = options.readonly === true;
    if ((options.fileMustExist || readonly) && file !== ':memory:' && !existsSync(file)) {
      const error = new Error('unable to open database file') as Error & { code?: string };
      error.code = 'SQLITE_CANTOPEN';
      throw error;
    }
    this.native = new BunDatabase(file, { readonly, create: !readonly, strict: true });
    this.name = file === ':memory:' || file.startsWith('file::memory:') ? ':memory:' : file;
    this.readonly = readonly;
    this.memory = this.name === ':memory:';
    this.native.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.floor(options.timeout ?? DEFAULT_BUSY_TIMEOUT_MS))}`);
  }

  get open(): boolean {
    try {
      this.native.query('SELECT 1').get();
      return true;
    } catch {
      return false;
    }
  }

  get inTransaction(): boolean {
    return this.native.inTransaction;
  }

  prepare<Result = unknown>(source: string): Statement<Result> {
    // Bun 1.4.4 leaves EXPLAIN cursors busy even after all() returns, so they
    // hold the schema on this connection until finalized. Scope each EXPLAIN
    // invocation to one native statement; ordinary prepared SQL stays reusable.
    const prepare = () => {
      const statement = this.native.prepare(source);
      const ref = new WeakRef(statement);
      this.#statements.add(ref);
      this.#collected.register(statement, ref);
      return statement;
    };
    const explain = /^\s*EXPLAIN\b/i.test(source);
    return new Statement<Result>(prepare(), source, explain ? prepare : undefined);
  }

  exec(source: string): this {
    this.native.exec(source);
    return this;
  }

  /** `PRAGMA <source>`; `{ simple: true }` returns the first column of the first row. */
  pragma(source: string, options: { simple?: boolean } = {}): unknown {
    const statement = this.native.prepare(`PRAGMA ${source}`);
    let rows: (Row | undefined)[];
    try {
      rows = statement.all().map((row) => normaliseRow(row as Row));
    } finally {
      statement.finalize();
    }
    if (options.simple) {
      const first = rows[0];
      if (!first || Array.isArray(first)) return undefined;
      return Object.values(first)[0];
    }
    return rows;
  }

  transaction<F extends (...args: never[]) => unknown>(fn: F): Transaction<F> {
    const wrapped = this.native.transaction(fn) as unknown as Transaction<F>;
    return wrapped;
  }

  /** `better-sqlite3`'s online backup, reproduced as `VACUUM INTO`. */
  backup(destination: string): Promise<{ totalPages: number; remainingPages: number }> {
    this.native.exec(`VACUUM INTO '${destination.replaceAll("'", "''")}'`);
    return Promise.resolve({ totalPages: 0, remainingPages: 0 });
  }

  defaultSafeIntegers(_enabled = true): this {
    return this;
  }

  close(): this {
    for (const ref of this.#statements) ref.deref()?.finalize();
    this.#statements.clear();
    this.native.close();
    return this;
  }
}

export namespace Database {
  /** The instance type, as `better-sqlite3` publishes it (`Database.Database`). */
  export type Database = DatabaseInstance;
  export type Statement<Result = unknown> = SqliteStatement<Result>;
  export type SqliteError = Error & { code?: string };
}

export default Database;
