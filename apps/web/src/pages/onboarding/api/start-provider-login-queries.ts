import { mutationOptions } from '@tanstack/react-query';

import { startProviderLogin } from './start-provider-login.ts';

export function startProviderLoginMutation() {
  return mutationOptions({
    mutationFn: startProviderLogin,
    networkMode: 'always',
    gcTime: 0,
  });
}
