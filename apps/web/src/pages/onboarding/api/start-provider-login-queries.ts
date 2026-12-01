import { mutationOptions } from '@tanstack/react-query';

import { issueProviderLoginAttempt, startProviderLogin } from './start-provider-login.ts';

/** The daemon issues the attempt's identity; it carries no prompt material. */
export function issueProviderLoginAttemptMutation() {
  return mutationOptions({
    mutationFn: issueProviderLoginAttempt,
    networkMode: 'always',
    gcTime: 0,
  });
}

export function startProviderLoginMutation() {
  return mutationOptions({
    mutationFn: startProviderLogin,
    networkMode: 'always',
    gcTime: 0,
  });
}
