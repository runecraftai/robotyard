/**
 * One real mission through the daemon's own launch path, in its own process so
 * the account home is the scratch one from the start. The backend CLI is a stub
 * on the PATH that reports what it can reach.
 *
 *   bun fenced-mission.ts <enforce|off> <working folder>
 */
import './paid-license.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [mode, cwd] = process.argv.slice(2);
if (!process.env.NODE_TEST_CONTEXT || !cwd || (mode !== 'enforce' && mode !== 'off')) throw new Error('launched by tests/mission-fenced.test.ts');

const { mountOfficialProviders } = await import('./official-providers.js');
await mountOfficialProviders();
const { config, setConfig } = await import('../../src/daemon/config/load.js');
const { TimonConfigSchema } = await import('../../src/daemon/config/schema.js');
setConfig(TimonConfigSchema.parse({ ...config(), host: { ...config().host, isolation: { ...config().host.isolation, filesystem: mode } } }));
const { spawnAgent, upsertAgent } = await import('../../src/daemon/agent.js');

upsertAgent({ name: 'probe.agent', system_prompt: 'witness.', config: { backend: 'claude', cwd, skills: [], memory_scope: 'NONE', permission_mode: 'auto' } });
await spawnAgent('probe.agent', 'report what you can reach');

const report = join(cwd, 'report.json');
const deadline = Date.now() + 60_000;
while (!existsSync(report) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
console.log(`REPORT ${existsSync(report) ? readFileSync(report, 'utf8') : 'null'}`);
process.exit(0);
