import { request } from '../../../shared/api/index.ts';

/** Ends the browser session; the daemon expires the cookie it issued. */
export function logout(): Promise<{ ok: true }> {
  return request<{ ok: true }>('/api/auth/logout', { method: 'POST', body: {} });
}
