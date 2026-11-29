import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * The house rules are enforced by oxlint, so the proof that they bite is a
 * fixture that fails and a fixture that stays quiet — run through the same
 * linter and the same plugin files the build uses.
 */
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const oxlint = join(repo, 'node_modules', '.bin', 'oxlint');
const config = join(repo, 'tools', 'oxlint-rules', 'fixtures', '.oxlintrc.json');

function lint(fixture: string) {
  const result = spawnSync(oxlint, ['-c', config, join(repo, 'tools', 'oxlint-rules', 'fixtures', fixture)], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, NODE_NO_WARNINGS: '1' },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const cases: { rule: string; fail: string; pass: string }[] = [
  {
    rule: 'no-fetch-outside-api',
    fail: 'pages/bots/ui/fail-fetch-in-view.ts',
    pass: 'pages/bots/api/pass-fetch-in-api.ts',
  },
  {
    rule: 'factory-fed-query',
    fail: 'pages/session/ui/fail-inline-query.ts',
    pass: 'pages/session/ui/pass-factory-query.ts',
  },
  {
    // `queryOptions` from the library wraps the same inline literal: not a factory.
    rule: 'factory-fed-query',
    fail: 'pages/session/ui/fail-inline-options-call.ts',
    pass: 'pages/session/ui/pass-factory-query.ts',
  },
  {
    // A `fetch` renamed before it is called is the same data path.
    rule: 'no-fetch-outside-api',
    fail: 'pages/bots/ui/fail-aliased-fetch.ts',
    pass: 'pages/bots/api/pass-fetch-in-api.ts',
  },
  {
    // A second stream in a view is a second data path, whatever it is called.
    rule: 'no-stream-outside-hook',
    fail: 'pages/bots/ui/fail-second-stream.tsx',
    pass: 'pages/bots/ui/use-own-stream.ts',
  },
  {
    rule: 'slice-import-boundary',
    fail: 'pages/onboarding/ui/fail-cross-slice-ui.ts',
    pass: 'pages/onboarding/ui/pass-slice-index.ts',
  },
  {
    rule: 'filename-case',
    fail: 'pages/bots/ui/PascalCaseFile.tsx',
    pass: 'pages/bots/ui/kebab-case-file.tsx',
  },
];

describe('the front architecture rules fire', () => {
  for (const entry of cases) {
    it(`${entry.rule}: the failing fixture fails, the passing one stays quiet`, () => {
      const failing = lint(entry.fail);
      const passing = lint(entry.pass);

      expect(failing.status).toBe(1);
      expect(failing.output).toContain(entry.rule);
      expect(passing.status).toBe(0);
      // oxlint's own summary says "0 errors": the rule id is the quiet signal.
      expect(passing.output).not.toContain(entry.rule);
    });
  }
});
