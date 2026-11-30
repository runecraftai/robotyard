import { mutationOptions } from '@tanstack/react-query';

import { startWelcome } from './start-welcome.ts';

export const startWelcomeKeys = {
  root: ['bots', 'welcome-start'] as const,
};

export function startWelcomeMutation() {
  return mutationOptions({
    mutationKey: startWelcomeKeys.root,
    mutationFn: startWelcome,
  });
}
