import { mutationOptions } from '@tanstack/react-query';

import { agentConfigKeys } from './get-agent-config-queries.ts';
import { mainAgentKeys } from './get-main-agent-queries.ts';
import { saveAgentConfig } from './save-agent-config.ts';

export const saveAgentConfigKeys = {
  root: ['onboarding', 'save-agent-config'] as const,
};

export function saveAgentConfigMutation() {
  return mutationOptions({
    mutationKey: saveAgentConfigKeys.root,
    mutationFn: saveAgentConfig,
    onSuccess: (_result, variables, _context, { client }) => {
      void client.invalidateQueries({ queryKey: agentConfigKeys.agent(variables.name) });
      void client.invalidateQueries({ queryKey: mainAgentKeys.root });
    },
  });
}
