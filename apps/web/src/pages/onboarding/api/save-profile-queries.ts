import { mutationOptions } from '@tanstack/react-query';

import { profileKeys } from './get-profile-queries.ts';
import { saveProfile } from './save-profile.ts';

export const saveProfileKeys = {
  root: [...profileKeys.root, 'save'] as const,
};

export function saveProfileMutation() {
  return mutationOptions({
    mutationKey: saveProfileKeys.root,
    mutationFn: saveProfile,
  });
}
