import { mutationOptions } from '@tanstack/react-query';

import { sessionKeys } from '../../session/index.ts';

import { logout } from './logout.ts';

export const logoutKeys = {
  root: ['login', 'sign-out'] as const,
};

export function logoutMutation() {
  return mutationOptions({
    mutationKey: logoutKeys.root,
    mutationFn: logout,
    onSuccess: (_result, _variables, _context, { client }) => {
      void client.invalidateQueries({ queryKey: sessionKeys.me });
    },
  });
}
