import type { MeResponse } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * Who the browser is, on a fresh home and on a signed-in one alike. The
 * answer also carries the two first-run facts the account step needs: whether
 * an account has to be created, and whether this listener asks for the local
 * setup token before it will create one.
 */
export function getSession(signal?: AbortSignal): Promise<MeResponse> {
  return request<MeResponse>('/api/auth/me', { signal });
}
