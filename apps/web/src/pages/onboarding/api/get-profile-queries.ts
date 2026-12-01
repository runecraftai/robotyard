import { queryOptions } from '@tanstack/react-query';

import { getProfile } from './get-profile.ts';

export const profileKeys = {
  root: ['onboarding', 'profile'] as const,
};

export function onboardingProfileQuery(enabled = true) {
  return queryOptions({
    queryKey: profileKeys.root,
    queryFn: ({ signal }) => getProfile(signal),
    staleTime: 0,
    enabled,
  });
}
