import type { ColorScheme } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/**
 * The signed-in scheme preference: the account's own answer, not the browser's
 * preview. The first-run stash is cleared by the caller once this lands.
 */
export function saveScheme(scheme: ColorScheme): Promise<{ scheme: ColorScheme }> {
  return request<{ scheme: ColorScheme }>('/api/prefs', { method: 'PUT', body: { scheme } });
}
