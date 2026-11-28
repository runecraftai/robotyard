/**
 * The rest of the Bun globals the daemon uses, and nothing else.
 * See `bun-sqlite.d.ts` for why `@types/bun` is not loaded project-wide.
 */

/** `Bun.Terminal`, the PTY the web terminal host spawns the shell in. */
interface BunTerminal {
  readonly closed: boolean;
  write(data: string | Uint8Array): void;
  resize(columns: number, rows: number): void;
  close(): void;
}

interface BunTerminalOptions {
  cols: number;
  rows: number;
  data(terminal: BunTerminal, data: Uint8Array): void;
  exit?(terminal: BunTerminal, exitCode: number, signalCode: number | null): void;
}

interface BunSubprocess {
  readonly pid: number;
  readonly stdin: WritableStream<Uint8Array> | null;
  readonly stdout: ReadableStream<Uint8Array> | null;
  readonly stderr: ReadableStream<Uint8Array> | null;
  readonly terminal?: BunTerminal;
  readonly exited: Promise<number>;
  readonly signalCode: string | null;
  readonly exitCode: number | null;
  kill(signal?: number | string): void;
  ref(): void;
  unref(): void;
}

interface BunSpawnOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  stdio?: unknown;
  terminal?: BunTerminalOptions;
}

interface BunGlobals {
  spawn(command: string[], options?: BunSpawnOptions): BunSubprocess;
  gc(force?: boolean): void;
  sleep(ms: number): Promise<void>;
}

declare const Bun: BunGlobals;

interface ImportMeta {
  /** `import.meta.main`: Bun's entry-point flag, read by `db/migrate.ts`. */
  readonly main: boolean;
  /** `import.meta.dir`: Bun's directory of the module, read by `db/migrate.ts`. */
  readonly dir: string;
}

declare namespace NodeJS {
  interface ProcessVersions {
    /** Set when the process runs on Bun. */
    readonly bun?: string;
  }
}

/** The one hook the test preload takes from Bun's runner. */
declare module 'bun:test' {
  export function afterEach(hook: () => void | Promise<void>): void;
  export function spyOn(target: object, name: string): {
    mockImplementation(replacement: (...args: never[]) => unknown): { mockRestore(): void };
  };
}
