import { mutationOptions } from '@tanstack/react-query';

import { checkProviderClis } from './check-provider-clis.ts';
import { providerCliKeys } from './list-provider-clis-queries.ts';

export const checkProviderClisKeys = {
  root: [...providerCliKeys.root, 'check'] as const,
};

export function checkProviderClisMutation() {
  return mutationOptions({
    mutationKey: checkProviderClisKeys.root,
    mutationFn: checkProviderClis,
    onSuccess: (inventory, _variables, _context, { client }) => {
      client.setQueryData(providerCliKeys.root, inventory);
    },
  });
}
