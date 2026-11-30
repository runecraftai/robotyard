import { mutationOptions } from '@tanstack/react-query';

import { usageKindKeys } from './get-usage-kind-queries.ts';
import { saveUsageKind } from './save-usage-kind.ts';

export const saveUsageKindKeys = {
  root: [...usageKindKeys.root, 'save'] as const,
};

export function saveUsageKindMutation() {
  return mutationOptions({
    mutationKey: saveUsageKindKeys.root,
    mutationFn: saveUsageKind,
  });
}
