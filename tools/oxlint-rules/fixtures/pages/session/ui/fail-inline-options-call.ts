// Failing fixture: the inline literal behind one more call — `queryOptions`
// imported from the library is not the slice's factory.
import { queryOptions, useQuery } from '@tanstack/react-query';

import { getSession } from './get-session.ts';

export function useSessionInlineOptions() {
  return useQuery(queryOptions({ queryKey: ['session-inline'], queryFn: getSession }));
}
