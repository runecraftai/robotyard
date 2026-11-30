import { mutationOptions } from '@tanstack/react-query';

import { startProviderLogin } from './start-provider-login.ts';

export const startProviderLoginKeys = {
  root: ['onboarding', 'provider-login-start'] as const,
};

export function startProviderLoginMutation() {
  return mutationOptions({
    mutationKey: startProviderLoginKeys.root,
    mutationFn: startProviderLogin,
  });
}
