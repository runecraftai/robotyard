/**
 * "What brings you here?" (the source's `steps/profile.tsx`): three rows and the
 * optional usage-kind rows beneath them. The rows' mascot heads are **held**
 * with the mascot family: no substitute art is drawn here.
 *
 * Each answer is written on selection, and the highlight comes from the
 * endpoint's own query data — never from the click. A failed write leaves the
 * earlier saved choice in place, announces it and keeps the reader on this
 * screen: no optimistic "saved" claim, no advance, no automatic retry.
 */
import { useState, type ReactElement } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  onboardingProfileQuery,
  profileKeys,
  saveProfileMutation,
  saveUsageKindMutation,
  usageKindKeys,
  usageKindQuery,
} from '../index.ts';
import {
  ONBOARDING_PROFILES,
  isUsageKind,
  type OnboardingProfile,
  type UsageKind,
} from '../onboarding-profile.ts';
import { UsageKindChoice } from './usage-kind-choice.tsx';

const ROWS: Readonly<Record<OnboardingProfile, { title: string; description: string }>> = {
  developer: {
    title: 'I write code',
    description: 'Agents that code, review and merge in my repositories.',
  },
  automation: {
    title: 'I automate',
    description: 'Email, calendar, watch, routines: work that runs on its own.',
  },
  beginner: {
    title: "I'm discovering",
    description: 'I want to understand AI agents, step by step.',
  },
};

type Problem = null | 'profile' | 'usage';

export function ProfileStep({ onContinue }: { onContinue: (profile: OnboardingProfile | null) => void }): ReactElement {
  const profileQuery = useQuery(onboardingProfileQuery());
  const usageQuery = useQuery(usageKindQuery());
  const saveProfile = useMutation(saveProfileMutation());
  const saveUsage = useMutation(saveUsageKindMutation());
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<Problem>(null);
  const [retryProfile, setRetryProfile] = useState<OnboardingProfile | null>(null);
  const [retryUsage, setRetryUsage] = useState<UsageKind | null>(null);

  // The confirmed answers are the endpoint's, not this page's clicks.
  const confirmedProfile = profileQuery.data?.profile ?? null;
  const confirmedUsage = usageQuery.data?.usageKind ?? null;
  const busy = saveProfile.isPending || saveUsage.isPending;

  const chooseProfile = async (profile: OnboardingProfile): Promise<void> => {
    if (busy) return;
    // Picking the option that is already saved clears a failed attempt without a write.
    if (profile === confirmedProfile) {
      setProblem(problem === 'profile' ? null : problem);
      setRetryProfile(null);
      return;
    }
    setProblem(null);
    setRetryProfile(null);
    try {
      const answer = await saveProfile.mutateAsync(profile);
      // Only the successful update enters the cache, under the factory's own key.
      queryClient.setQueryData(profileKeys.root, answer);
    } catch {
      setRetryProfile(profile);
      setProblem('profile');
    } finally {
      saveProfile.reset();
    }
  };

  const chooseUsage = async (kind: UsageKind): Promise<void> => {
    if (busy) return;
    if (kind === confirmedUsage) {
      setProblem(problem === 'usage' ? null : problem);
      setRetryUsage(null);
      return;
    }
    setProblem(null);
    setRetryUsage(null);
    try {
      const answer = await saveUsage.mutateAsync(kind);
      queryClient.setQueryData(usageKindKeys.root, answer);
    } catch {
      setRetryUsage(kind);
      setProblem('usage');
    } finally {
      saveUsage.reset();
    }
  };

  const retry = (): void => {
    if (problem === 'profile' && retryProfile !== null) void chooseProfile(retryProfile);
    if (problem === 'usage' && retryUsage !== null) void chooseUsage(retryUsage);
  };

  const continueProfile = confirmedProfile;
  const canContinue = continueProfile !== null && problem === null && !busy;

  return (
    <section className="ry-column ry-profile" data-onboarding-step="profile">
      <h1 className="ry-title">What brings you here?</h1>
      <p className="ry-subtitle">RobotYard tunes its defaults and its tour to your answer.</p>
      <div role="group" aria-label="What brings you here?" className="ry-card-list">
        {ONBOARDING_PROFILES.map((profile) => {
          const chosen = confirmedProfile === profile;
          return (
            <button
              key={profile}
              type="button"
              className="ry-choice"
              data-profile={profile}
              aria-pressed={chosen}
              disabled={busy}
              onClick={() => void chooseProfile(profile)}
            >
              <span>
                <span className="ry-choice-title">{ROWS[profile].title}</span>
                <span className="ry-choice-detail">{ROWS[profile].description}</span>
              </span>
              <span aria-hidden className={chosen ? 'ry-choice-check ry-choice-check-on' : 'ry-choice-check'}>
                {chosen ? '✓' : ''}
              </span>
            </button>
          );
        })}
      </div>
      <UsageKindChoice value={isUsageKind(confirmedUsage) ? confirmedUsage : null} disabled={busy} onChoose={(kind) => void chooseUsage(kind)} />
      <p role="alert" aria-live="assertive" className="ry-status" data-profile-status>
        {problem === null ? '' : 'Your choice could not be saved. Try again.'}
      </p>
      {problem !== null && (
        <button type="button" className="ry-button-quiet" onClick={retry} disabled={busy}>
          Retry
        </button>
      )}
      <div className="ry-actions">
        <button type="button" className="ry-button" data-profile-continue disabled={!canContinue} onClick={() => onContinue(confirmedProfile)}>
          Continue
        </button>
      </div>
      {continueProfile === null && <p className="ry-note">Choose what brings you here to continue.</p>}
    </section>
  );
}
