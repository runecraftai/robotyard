import { mutationOptions } from '@tanstack/react-query';

import { setupAccount } from './setup-account.ts';

export const setupAccountKeys = {
  root: ['onboarding', 'setup-account'] as const,
};

export function setupAccountMutation() {
  return mutationOptions({
    mutationKey: setupAccountKeys.root,
    mutationFn: setupAccount,
  });
}
