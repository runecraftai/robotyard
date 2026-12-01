import { mutationOptions } from '@tanstack/react-query';

import { saveScheme } from './save-scheme.ts';

export const schemeKeys = {
  root: ['onboarding', 'scheme'] as const,
};

export function saveSchemeMutation() {
  return mutationOptions({
    mutationKey: schemeKeys.root,
    mutationFn: saveScheme,
  });
}
