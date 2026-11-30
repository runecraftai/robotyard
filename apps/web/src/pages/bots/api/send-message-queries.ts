import { mutationOptions } from '@tanstack/react-query';

import { missionHistoryKeys } from './get-mission-history-queries.ts';
import { sendMessage } from './send-message.ts';

export const sendMessageKeys = {
  root: ['bots', 'send-message'] as const,
};

export function sendMessageMutation() {
  return mutationOptions({
    mutationKey: sendMessageKeys.root,
    mutationFn: sendMessage,
    onSuccess: (_result, variables, _context, { client }) => {
      // The owner's own message is persisted by the daemon: read it back rather
      // than mirroring the text in local state.
      void client.invalidateQueries({ queryKey: missionHistoryKeys.mission(variables.missionId) });
    },
  });
}
