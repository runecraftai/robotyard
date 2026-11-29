import { mutationOptions } from '@tanstack/react-query';

import { applySetup } from './apply-setup.ts';

export const applySetupKeys = {
  root: ['onboarding', 'apply-setup'] as const,
};

export function applySetupMutation() {
  return mutationOptions({
    mutationKey: applySetupKeys.root,
    mutationFn: applySetup,
  });
}
