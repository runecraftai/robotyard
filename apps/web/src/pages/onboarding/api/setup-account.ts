import type { ColorScheme, SessionUser } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

export type SetupAccountInput = {
  email: string;
  name: string;
  password: string;
  scheme?: ColorScheme;
  /** The local proof of presence an exposed listener asks for; absent on the loopback. */
  setupToken?: string;
};

/**
 * Create the one local first admin. No email challenge travels with it: the
 * account is local, and the daemon answers `201` with the session cookie that
 * signs the owner in.
 */
export function setupAccount(input: SetupAccountInput): Promise<{ user: SessionUser }> {
  return request<{ user: SessionUser }>('/api/auth/setup', { method: 'POST', body: input });
}
