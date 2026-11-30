// Passing fixture: the view is fed by the factory its slice declares.
import { useQuery } from '@tanstack/react-query';

import { sessionQuery } from '../api/get-session-queries.ts';

export function useSessionFactory() {
  return useQuery(sessionQuery());
}
