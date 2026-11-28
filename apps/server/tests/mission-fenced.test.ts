/**
 * A mission launched by the daemon under Bun runs inside the fence the build
 * produces: the daemon's secrets and another product's home are out of reach,
 * and its own commands and MCP server still start. The same mission with the
 * fence off is the control.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findFenceBinary, probeFence } from '../src/daemon/host/fence.js';
import { MISSION_BIN_DIR } from '../src/daemon/host/mission-bin.js';

const server = join(import.meta.dirname, '..');
// Where the build writes, named here on its own: a daemon that stops finding it must fail, not skip.
const built = join(server, 'native', 'fence', 'build', `linux-${process.arch}`, 'timon-fence');
const skip = !existsSync(built) ? 'no fence launcher built for this machine (Linux with a C compiler only)'
  : !probeFence(built).available ? `no fence on this kernel: ${probeFence(built).reason}` : false;

/** What the stub CLI does once the daemon has started it. */
const PROBE = `
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
const home = process.env.HOME;
const own = process.env.ROBOTYARD_HOME;
const out = {};
const read = (name, file) => { try { readFileSync(file); out[name] = 'read'; } catch (error) { out[name] = error.code; } };
read('token', join(own, 'daemon-token'));
read('database', join(own, 'timon.db'));
read('secretKey', join(own, 'secret-key'));
read('otherToken', join(home, '.timon', 'daemon-token'));
read('sshKey', join(home, '.ssh', 'id_ed25519'));
try { writeFileSync('work.txt', 'x'); out.writeWork = 'ok'; } catch (error) { out.writeWork = error.code; }
for (const name of ['robot', 'timon']) {
  const run = spawnSync('/bin/sh', ['-c', 'command -v ' + name + ' && ' + name + ' --help'], { encoding: 'utf8', timeout: 30000 });
  out[name] = { path: run.stdout.split('\\n')[0], status: run.status, error: run.stderr.slice(0, 300) };
}
const mcp = spawnSync(process.execPath, [MCP], {
  input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '0' } } }) + '\\n',
  encoding: 'utf8', timeout: 30000,
});
out.mcp = { answered: mcp.stdout.includes('"serverInfo"'), error: mcp.stderr.slice(0, 300) };
writeFileSync('report.json', JSON.stringify(out));
`;

type Report = {
  token: string; database: string; secretKey: string; otherToken: string; sshKey: string; writeWork: string;
  robot: { path: string; status: number; error: string }; timon: { path: string; status: number; error: string };
  mcp: { answered: boolean; error: string };
};

function mission(mode: 'enforce' | 'off'): Report {
  const user = mkdtempSync(join(tmpdir(), 'ry-fenced-'));
  try {
    const home = join(user, 'ry-home');
    const work = join(user, 'work');
    const stubs = join(user, 'stubs');
    for (const dir of [home, work, stubs, join(user, '.timon'), join(user, '.ssh')]) mkdirSync(dir, { recursive: true });
    for (const file of [join(home, 'daemon-token'), join(home, 'secret-key'), join(user, '.timon', 'daemon-token'), join(user, '.ssh', 'id_ed25519')]) writeFileSync(file, 'secret\n', { mode: 0o600 });
    writeFileSync(join(stubs, 'probe.mjs'), `const MCP = ${JSON.stringify(join(server, 'bin', 'timon-mcp.mjs'))};\n${PROBE}`);
    writeFileSync(join(stubs, 'claude'), `#!/bin/sh\nexec "$ROBOTYARD_BUN" ${JSON.stringify(join(stubs, 'probe.mjs'))}\n`, { mode: 0o755 });
    const env: NodeJS.ProcessEnv = {
      PATH: `${stubs}:/usr/bin:/bin`, HOME: user, TMPDIR: tmpdir(), NODE_TEST_CONTEXT: 'bun-test',
      TIMON_HOME: home, TIMON_RESOURCE_GUARD_ENABLED: '0',
    };
    const run = spawnSync(process.execPath, [join(server, 'tests', 'helpers', 'fenced-mission.ts'), mode, work], { env, encoding: 'utf8', timeout: 90_000 });
    const line = run.stdout.split('\n').find((l) => l.startsWith('REPORT '));
    assert.ok(line && line !== 'REPORT null', `no report (exit ${run.status}):\n${run.stdout}\n${run.stderr}`);
    return JSON.parse(line.slice('REPORT '.length)) as Report;
  } finally {
    rmSync(user, { recursive: true, force: true });
  }
}

test('a mission the daemon launches under Bun runs fenced, with its own commands and MCP server working', { skip, timeout: 120_000 }, () => {
  assert.equal(findFenceBinary(), built);
  const report = mission('enforce');
  for (const name of ['token', 'database', 'secretKey', 'otherToken', 'sshKey'] as const) assert.equal(report[name], 'EACCES', `${name}: ${report[name]}`);
  assert.equal(report.writeWork, 'ok');
  for (const name of ['robot', 'timon'] as const) {
    assert.equal(report[name].path, join(MISSION_BIN_DIR, name));
    assert.equal(report[name].status, 0, report[name].error);
  }
  assert.ok(report.mcp.answered, report.mcp.error);
});

test('control: with the fence off the same mission reaches those files', { skip, timeout: 120_000 }, () => {
  const report = mission('off');
  for (const name of ['token', 'database', 'secretKey', 'otherToken', 'sshKey'] as const) assert.equal(report[name], 'read', name);
});
