import type { OnboardingProfileAnswer } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** The account's saved profile, or nulls when it has not answered yet. */
export function getProfile(signal?: AbortSignal): Promise<OnboardingProfileAnswer> {
  return request<OnboardingProfileAnswer>('/api/onboarding/profile', { signal });
}
