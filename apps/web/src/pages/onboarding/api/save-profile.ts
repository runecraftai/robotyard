import type { OnboardingProfile, OnboardingProfileAnswer } from '@robotyard/contracts';

import { request } from '../../../shared/api/index.ts';

/** Writes only the enum id; the daemon attaches its own timestamp. */
export function saveProfile(profile: OnboardingProfile): Promise<OnboardingProfileAnswer> {
  return request<OnboardingProfileAnswer>('/api/onboarding/profile', { method: 'PUT', body: { profile } });
}
