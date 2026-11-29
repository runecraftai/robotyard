/**
 * The RobotYard composition: what this product runs on top of the inherited
 * bundled catalogue, and the one provider lane it starts.
 *
 * Two differences from the catalogue, and neither is a setting:
 *
 *  - **No product telemetry and no update probes.** The approved slice forbids
 *    them outright (criterion 17: local account email, telemetry, lead
 *    requests, remote licence, update probes and fallback-provider activity are
 *    each zero), and the screens tell the owner there are no usage statistics.
 *    Excluding the modules here means they are never composed, never listed and
 *    never start; a stored `modules` setting cannot bring them back.
 *  - **One provider lane, Codex.** The day-one lane is one RobotYard-owned Codex
 *    account. Other providers stay visible with their real state, but the daemon
 *    starts none of their programs on its own: every boot probe, readiness
 *    check and update read is confined to the selected provider.
 */
import { CATALOG } from './catalog.js';
import type { ModuleDescriptor } from './registry.js';
import { isSelectedProvider } from '@robotyard/contracts';

/** The provider lane itself lives in the shared contract: the browser needs it too. */
export { SELECTED_PROVIDER, isSelectedProvider } from '@robotyard/contracts';

/** Bundled modules this product never composes, whatever the settings say. */
export const EXCLUDED_MODULES: readonly string[] = ['@timon/telemetry', '@timon/updates'];

/** The catalogue the daemon composes. */
export const ROBOTYARD_CATALOG: readonly ModuleDescriptor[] = CATALOG.filter(
  (module) => !EXCLUDED_MODULES.includes(module.id),
);

/** `backends` narrowed to the lane, order kept. */
export function selectedProviders(backends: readonly string[]): string[] {
  return backends.filter(isSelectedProvider);
}
