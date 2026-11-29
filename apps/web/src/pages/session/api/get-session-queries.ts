import { queryOptions } from '@tanstack/react-query';

import { getSession } from './get-session.ts';

/**
 * The session's keys, declared next to the factory that uses them. Views call
 * `sessionQuery()`; no component builds `['session']` by hand.
 */
export const sessionKeys = {
  me: ['session', 'me'] as const,
};

export function sessionQuery() {
  return queryOptions({
    queryKey: sessionKeys.me,
    queryFn: ({ signal }) => getSession(signal),
    // A cookie can expire under an open tab: every read asks the daemon again.
    staleTime: 0,
  });
}
