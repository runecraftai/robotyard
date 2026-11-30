// Failing fixture: the query options are built inline, with a key made up here.
import { useQuery } from '@tanstack/react-query';

import { getSession } from './get-session.ts';

export function useSessionInline() {
  return useQuery({ queryKey: ['session'], queryFn: getSession });
}
