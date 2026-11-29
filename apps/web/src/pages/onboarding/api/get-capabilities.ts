import { request } from '../../../shared/api/index.ts';

/**
 * The one capability the onboarding flow needs: whether the daemon has already
 * written `timon.config.json`. `firstRun` is `false` from the moment that file
 * exists, so a reload after the configuration write knows it must not offer the
 * write again (R10) — the fact comes from the daemon, never from a mutation the
 * previous page load performed.
 */
export type Capabilities = {
  firstRun: boolean;
};

export function getCapabilities(signal?: AbortSignal): Promise<Capabilities> {
  return request<Capabilities>('/api/capabilities', { signal });
}
