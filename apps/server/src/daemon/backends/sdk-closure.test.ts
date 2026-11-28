/**
 * The published half of the SDK (`@timon-ai/sdk/provider`, `/testing`) re-exports
 * modules that live in the daemon's tree. That is only safe while every module it
 * reaches is a LEAF: no database, no host adapter, no settings, no license. One
 * stray import (a helper that reads `paths.ts`, a type taken from `agent.ts`)
 * would drag the daemon into a third-party plugin — executing `paths.ts` at load
 * time, or shipping `license/` in the package — and nothing would say so.
 *
 * So the closure of both entry points is pinned by name. Adding a module to it is
 * a decision: read it, then add it here.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';

const REPO = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const ENTRIES = ['packages/sdk/src/provider.ts', 'packages/sdk/src/testing.ts'];

/** Every module the two entry points reach, with who pulled it in. */
function closure(): { files: Map<string, string | null>; bare: Map<string, string>; unresolved: string[] } {
  const files = new Map<string, string | null>();
  const bare = new Map<string, string>();
  const unresolved: string[] = [];
  const queue = ENTRIES.map((entry) => resolve(REPO, entry));
  for (const entry of queue) files.set(entry, null);
  while (queue.length) {
    const file = queue.shift()!;
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true);
    for (const { fileName } of importedFiles) {
      if (!fileName.startsWith('.')) { bare.set(fileName, file); continue; }
      let target = resolve(dirname(file), fileName).replace(/\.js$/, '.ts');
      if (!existsSync(target)) {
        const index = resolve(dirname(file), fileName, 'index.ts');
        if (existsSync(index)) target = index; else { unresolved.push(`${fileName} from ${relative(REPO, file)}`); continue; }
      }
      if (!files.has(target)) { files.set(target, file); queue.push(target); }
    }
  }
  return { files, bare, unresolved };
}

const rel = (p: string): string => relative(REPO, p).split('\\').join('/');

/** What the published SDK may be made of. */
const ALLOWED = new Set([
  'packages/sdk/src/provider.ts',
  'packages/sdk/src/testing.ts',
  'packages/sdk/src/dictation.ts',
  'packages/sdk/src/product-credential-dirs.ts',
  'packages/sdk/src/testing/bind.ts',
  'packages/sdk/src/testing/context.ts',
  'packages/sdk/src/testing/dictation.ts',
  'packages/sdk/src/testing/fake-cli.ts',
  'packages/sdk/src/testing/hostile.ts',
  'packages/sdk/src/testing/index.ts',
  'packages/sdk/src/testing/acp-checks.ts',
  'packages/sdk/src/testing/line-checks.ts',
  'packages/sdk/src/testing/remote-checks.ts',
  'packages/sdk/src/testing/runtime.ts',
  'packages/sdk/src/testing/transcript.ts',
  'packages/sdk/src/testing/types.ts',
  'apps/server/src/daemon/ask-mcp.ts',
  'apps/server/src/daemon/rate-limit.ts',
  'apps/server/src/daemon/secrets/redact.ts',
  'apps/server/src/daemon/backends/account-usage.ts',
  'apps/server/src/daemon/backends/acp/auth.ts',
  'apps/server/src/daemon/backends/acp/conversation-transport.ts',
  'apps/server/src/daemon/backends/acp/driver.ts',
  'apps/server/src/daemon/backends/acp/events.ts',
  'apps/server/src/daemon/backends/acp/extensions.ts',
  'apps/server/src/daemon/backends/acp/models.ts',
  'apps/server/src/daemon/backends/acp/provider.ts',
  // The ACP provider marks its codec as declaring stdio MCP servers only (TODO #1071): a WeakSet and
  // two functions, no import at all.
  'apps/server/src/daemon/backends/acp/stdio-only-mcp.ts',
  'apps/server/src/daemon/backends/acp/transport.ts',
  'apps/server/src/daemon/backends/acp/wire.ts',
  'apps/server/src/daemon/backends/catalog-model.ts',
  'apps/server/src/daemon/backends/session-questions.ts',
  'apps/server/src/daemon/backends/codecs/acp-rpc.ts',
  'apps/server/src/daemon/backends/codecs/events.ts',
  'apps/server/src/daemon/backends/codecs/json-lines.ts',
  'apps/server/src/daemon/backends/codecs/stream-json.ts',
  'apps/server/src/daemon/backends/codex-mcp-approval.ts',
  'apps/server/src/daemon/backends/command-policy.ts',
  'apps/server/src/daemon/backends/credential-home-dirs.ts',
  'apps/server/src/daemon/backends/dialect-check.ts',
  'apps/server/src/daemon/backends/engine/definition.ts',
  'apps/server/src/daemon/backends/engine/definition-check.ts',
  'apps/server/src/daemon/backends/engine/driver-brand.ts',
  'apps/server/src/daemon/backends/engine/engine.ts',
  'apps/server/src/daemon/backends/engine/index.ts',
  'apps/server/src/daemon/backends/engine/legacy.ts',
  'apps/server/src/daemon/backends/engine/native.ts',
  'apps/server/src/daemon/backends/engine/line-splitter.ts',
  'apps/server/src/daemon/backends/engine/lines-driver.ts',
  'apps/server/src/daemon/backends/mcp-paths.ts',
  'apps/server/src/daemon/backends/mcp-preapproved.ts',
  'apps/server/src/daemon/backends/mcp-serialize.ts',
  'apps/server/src/daemon/backends/model-ids.ts',
  'apps/server/src/daemon/backends/package-cache-env.ts',
  'apps/server/src/daemon/backends/oauth-store.ts',
  'apps/server/src/daemon/backends/permission-models.ts',
  'apps/server/src/daemon/backends/provider-agent-config.ts',
  'apps/server/src/daemon/backends/provider-plugin-context.ts',
  'apps/server/src/daemon/backends/provider-declarations.ts',
  'apps/server/src/daemon/backends/provider-runtime.ts',
  'apps/server/src/daemon/backends/provider-services.ts',
  'apps/server/src/daemon/backends/reasoning-control.ts',
  'apps/server/src/daemon/backends/remote-session.ts',
  'apps/server/src/daemon/backends/scratch-dir.ts',
  'apps/server/src/daemon/backends/span-types.ts',
  'apps/server/src/daemon/backends/stream-json-spans.ts',
  'apps/server/src/daemon/backends/types.ts',
  'apps/server/src/daemon/backends/usage-error.ts',
]);

test('the SDK entry points reach only the allowed leaf modules', () => {
  const { files, unresolved } = closure();
  assert.deepEqual(unresolved, [], 'imports that resolve to no file');
  const reached = [...files.keys()].map(rel).sort();
  const stray = reached.filter((f) => !ALLOWED.has(f));
  assert.deepEqual(
    stray.map((f) => `${f} (pulled in by ${rel(files.get(resolve(REPO, f)) ?? '?')})`), [],
    'a module joined the published SDK. If that is intended, it must be a leaf (no database, host, settings or license): add it to ALLOWED once checked.',
  );
  const missing = [...ALLOWED].filter((f) => !reached.includes(f));
  assert.deepEqual(missing, [], 'allowed modules the SDK no longer reaches: remove them from ALLOWED so the list stays the truth');
});

test('the only packages the SDK imports are node: builtins', () => {
  const { bare } = closure();
  const outside = [...bare].filter(([specifier]) => !specifier.startsWith('node:'));
  assert.deepEqual(outside.map(([s, from]) => `${s} (from ${rel(from)})`), []);
});
