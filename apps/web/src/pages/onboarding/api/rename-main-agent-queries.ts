import { mutationOptions } from '@tanstack/react-query';

import { mainAgentKeys } from './get-main-agent-queries.ts';
import { renameMainAgent } from './rename-main-agent.ts';

export const renameMainAgentKeys = {
  root: ['onboarding', 'rename-main-agent'] as const,
};

export function renameMainAgentMutation() {
  return mutationOptions({
    mutationKey: renameMainAgentKeys.root,
    mutationFn: renameMainAgent,
    onSuccess: (_result, _variables, _context, { client }) => {
      void client.invalidateQueries({ queryKey: mainAgentKeys.root });
    },
  });
}
