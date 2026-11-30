import type { SessionUser } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** Local sign-in with the account this installation holds; the daemon sets the session cookie. */
export function login(input: { email: string; password: string }): Promise<{ user: SessionUser }> {
  return request<{ user: SessionUser }>('/api/auth/login', { method: 'POST', body: input });
}
