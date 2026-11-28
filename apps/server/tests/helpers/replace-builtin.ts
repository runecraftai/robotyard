/**
 * A function of a Node built-in replaced for one case, as the code under test
 * sees it through a named import. Node syncs the default export into the named
 * ones; Bun does not, and its own spy on the namespace does the same job.
 */
import { createRequire, syncBuiltinESMExports } from 'node:module';

const require = createRequire(import.meta.url);

/** Returns the call that puts the original back. */
export async function replaceBuiltin<M extends 'node:fs' | 'node:os'>(module: M, name: string, replacement: (...args: never[]) => unknown): Promise<() => void> {
  if (process.versions.bun) {
    const { spyOn } = await import('bun:test');
    const spy = spyOn(await import(module) as Record<string, (...args: never[]) => unknown>, name).mockImplementation(replacement);
    return () => { spy.mockRestore(); };
  }
  const builtin = require(module) as Record<string, unknown>;
  const original = builtin[name];
  builtin[name] = replacement;
  syncBuiltinESMExports();
  return () => { builtin[name] = original; syncBuiltinESMExports(); };
}
