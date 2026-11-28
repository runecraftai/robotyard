import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The daemon's package root — `<root>/dist/…` when compiled, and
 * `<root>/src/daemon/…` under tsx, because `tsconfig.json` keeps `dist/` at the
 * position `bin/` and the packaging scripts expect (`rootDir: src/daemon`).
 *
 * The two layouts differ by one directory, so the root is the nearest ancestor
 * holding the package manifest. Read it instead of counting `..`: a file that
 * later moves inside `src/daemon/` does not need the count adjusted.
 */
export function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    dir = resolve(dir, '..');
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
}
