/**
 * The Bun surface the daemon compiles against.
 *
 * The daemon is a `node:*` program that happens to *run* on Bun: `@types/bun`
 * replaces Node's `node:child_process` and `node:fs` declarations with its own
 * shapes, and loading it project-wide turns every `ChildProcess.once(...)` in
 * the tree into an error. So `tsconfig.daemon.json` and
 * `apps/server/tsconfig.build.json` load `node` only, and the few Bun APIs the
 * daemon really uses are declared here.
 *
 * Anything added to this file is a Bun-specific call site that should be
 * readable from `bun:sqlite`, `Bun.spawn`/`Bun.Terminal`, `import.meta.main` or
 * `process.versions.bun`.
 */

declare module 'bun:sqlite' {
  type BindValue = string | number | bigint | boolean | null | Uint8Array;
  type BindParameters = Record<string, BindValue> | readonly BindValue[];

  export interface Statement {
    readonly columnNames: string[];
    readonly paramsCount: number;
    readonly reader: boolean;
    run(...parameters: unknown[]): { changes: number; lastInsertRowid: number | bigint };
    get(...parameters: unknown[]): Record<string, unknown> | null;
    all(...parameters: unknown[]): Record<string, unknown>[];
    values(...parameters: unknown[]): unknown[][];
    iterate(...parameters: unknown[]): IterableIterator<Record<string, unknown>>;
    safeIntegers(enabled?: boolean): Statement;
    finalize(): void;
    toString(): string;
  }

  export interface DatabaseOptions {
    readonly?: boolean;
    create?: boolean;
    strict?: boolean;
  }

  export class Database {
    constructor(filename?: string, options?: DatabaseOptions);
    readonly filename: string;
    inTransaction: boolean;
    prepare(source: string): Statement;
    query(source: string): Statement;
    run(source: string, ...parameters: unknown[]): void;
    exec(source: string): void;
    transaction<A extends unknown[], R>(fn: (...args: A) => R): ((...args: A) => R) & {
      deferred(...args: A): R;
      immediate(...args: A): R;
      exclusive(...args: A): R;
      readonly database: Database;
    };
    close(): void;
    serialize(): Uint8Array;
    loadExtension(path: string, entrypoint?: string): void;
  }

  export type { BindParameters };
}
