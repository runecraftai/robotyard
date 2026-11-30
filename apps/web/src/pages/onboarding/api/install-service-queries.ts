import { mutationOptions } from '@tanstack/react-query';

import { installService } from './install-service.ts';
import { serviceStatusKeys } from './get-service-status-queries.ts';

export const installServiceKeys = {
  root: ['onboarding', 'install-service'] as const,
};

export function installServiceMutation() {
  return mutationOptions({
    mutationKey: installServiceKeys.root,
    mutationFn: installService,
    // A registered unit changes what the service step reads back.
    onSuccess: (_result, _variables, _context, { client }) => {
      void client.invalidateQueries({ queryKey: serviceStatusKeys.root });
    },
  });
}
