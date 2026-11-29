import { mutationOptions } from '@tanstack/react-query';

import { sessionKeys } from '../../session/index.ts';

import { login } from './login.ts';

export const loginKeys = {
  root: ['login', 'sign-in'] as const,
};

export function loginMutation() {
  return mutationOptions({
    mutationKey: loginKeys.root,
    mutationFn: login,
    onSuccess: (_result, _variables, _context, { client }) => {
      void client.invalidateQueries({ queryKey: sessionKeys.me });
    },
  });
}
