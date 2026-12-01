import { mutationOptions } from '@tanstack/react-query';

import { cancelProviderLogin } from './cancel-provider-login.ts';

export function cancelProviderLoginMutation() {
  return mutationOptions({
    mutationFn: cancelProviderLogin,
    networkMode: 'always',
    gcTime: 0,
  });
}
