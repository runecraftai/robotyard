import { request } from '../../../shared/api/index.ts';

export type ApplySetupResult = {
  firstSetup: boolean;
  restartRequired: boolean;
  teamOnboarding: boolean;
};

/**
 * The end of the first run: write the configuration the daemon will boot on.
 * The service must be installed first (that route closes once this one lands),
 * and a provider must be able to run, or the daemon refuses with `no_provider`.
 */
export function applySetup(): Promise<ApplySetupResult> {
  return request<ApplySetupResult>('/api/setup', {
    method: 'POST',
    body: { edition: 'expert', profile: 'linux-desktop', supervisor: 'systemd-user', appEnabled: false },
  });
}
