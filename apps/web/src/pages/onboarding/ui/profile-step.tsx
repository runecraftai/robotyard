/**
 * "What brings you here?" (the source's `steps/profile.tsx`): three rows, each
 * with its portrait slot, and the optional usage-kind rows beneath them. The
 * portraits are the approved `robot-heads` family (decision of 2026-11-30): one
 * library head per row, animated, in the slot the source gives it.
 *
 * Each answer is written on selection, and the highlight comes from the
 * endpoint's own query data — never from the click. A failed write leaves the
 * earlier saved choice in place, announces it and keeps the reader on this
 * screen: no optimistic "saved" claim, no advance, no automatic retry. The two
 * fields fail **independently**: a success in one never clears the other's
 * refusal, so Continue stays closed until each failure is retried or its saved
 * value is explicitly picked again (criterion 34).
 */
import { useState, type ReactElement } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RobotHead, type RobotHeadShape } from 'robot-heads';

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
import {
  afterProfileWrite,
  afterSavedPick,
  NO_PROFILE_FAILURES,
  profileMayContinue,
  type ProfileFailures,
} from '../profile-writes.ts';
import { UsageKindChoice } from './usage-kind-choice.tsx';

const ROWS: Readonly<Record<OnboardingProfile, { title: string; description: string; shape: RobotHeadShape; colour: string }>> = {
  developer: {
    title: 'I write code',
    description: 'Agents that code, review and merge in my repositories.',
    shape: 'rectangle',
    colour: '#3fa9ff',
  },
  automation: {
    title: 'I automate',
    description: 'Email, calendar, watch, routines: work that runs on its own.',
    shape: 'hexagon',
    colour: '#7ed957',
  },
  beginner: {
    title: "I'm discovering",
    description: 'I want to understand AI agents, step by step.',
    shape: 'circle',
    colour: '#ff5fbf',
  },
};

export function ProfileStep({ onContinue }: { onContinue: (profile: OnboardingProfile | null) => void }): ReactElement {
  const profileQuery = useQuery(onboardingProfileQuery());
  const usageQuery = useQuery(usageKindQuery());
  const saveProfile = useMutation(saveProfileMutation());
  const saveUsage = useMutation(saveUsageKindMutation());
  const queryClient = useQueryClient();
  // One refusal per field, and no shared "problem": a write that lands in the
  // other field is not evidence about this one (`profile-writes.ts`).
  const [failures, setFailures] = useState<ProfileFailures>(NO_PROFILE_FAILURES);

  // The confirmed answers are the endpoint's, not this page's clicks.
  const confirmedProfile = profileQuery.data?.profile ?? null;
  const confirmedUsage = usageQuery.data?.usageKind ?? null;
  const busy = saveProfile.isPending || saveUsage.isPending;

  const chooseProfile = async (profile: OnboardingProfile): Promise<void> => {
    if (busy) return;
    // Picking the option that is already saved clears this field's failed
    // attempt without a write — the saved value is the explicit answer now.
    if (profile === confirmedProfile) {
      setFailures((state) => afterSavedPick(state, 'profile'));
      return;
    }
    setFailures((state) => afterSavedPick(state, 'profile'));
    try {
      const answer = await saveProfile.mutateAsync(profile);
      // Only the successful update enters the cache, under the factory's own key.
      queryClient.setQueryData(profileKeys.root, answer);
      setFailures((state) => afterProfileWrite(state, { field: 'profile', value: profile, ok: true }));
    } catch {
      setFailures((state) => afterProfileWrite(state, { field: 'profile', value: profile, ok: false }));
    } finally {
      saveProfile.reset();
    }
  };

  const chooseUsage = async (kind: UsageKind): Promise<void> => {
    if (busy) return;
    if (kind === confirmedUsage) {
      setFailures((state) => afterSavedPick(state, 'usage'));
      return;
    }
    setFailures((state) => afterSavedPick(state, 'usage'));
    try {
      const answer = await saveUsage.mutateAsync(kind);
      queryClient.setQueryData(usageKindKeys.root, answer);
      setFailures((state) => afterProfileWrite(state, { field: 'usage', value: kind, ok: true }));
    } catch {
      setFailures((state) => afterProfileWrite(state, { field: 'usage', value: kind, ok: false }));
    } finally {
      saveUsage.reset();
    }
  };

  const retry = (): void => {
    if (failures.profile !== null) void chooseProfile(failures.profile);
    if (failures.usage !== null) void chooseUsage(failures.usage);
  };

  const continueProfile = confirmedProfile;
  const failedProfile = failures.profile;
  const failedUsage = failures.usage;
  const canContinue = profileMayContinue(failures, confirmedProfile) && !busy;
  // A read that failed is said, with one retry: the saved answer is the daemon's
  // fact, so a dropped read must not leave the screen with nothing selected and
  // no way to get the recommendation back (criterion 32).
  const readFailed = profileQuery.isError || usageQuery.isError;
  const readAgain = (): void => {
    void profileQuery.refetch();
    void usageQuery.refetch();
  };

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
              {/* V7's portrait slot: the approved library head, animated. */}
              <span className="ry-profile-portrait" data-profile-portrait={profile} aria-hidden>
                <RobotHead
                  shape={ROWS[profile].shape}
                  color={ROWS[profile].colour}
                  size={46}
                  state={chosen ? 'happy' : 'idle'}
                  antenna={false}
                  floorShadow={false}
                  interactive={false}
                  seed={profile === 'developer' ? 0.1 : profile === 'automation' ? 0.4 : 0.7}
                />
              </span>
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
      <p
        role="alert"
        aria-live="assertive"
        className="ry-status"
        data-profile-status
        data-failed-field={failedProfile !== null ? 'profile' : failedUsage !== null ? 'usage' : undefined}
      >
        {failedProfile !== null
          ? 'Your profile answer could not be saved. Your earlier choice stays, and nothing advances until this one is saved or you pick the saved one again.'
          : failedUsage !== null
            ? 'Your usage answer could not be saved. Your earlier choice stays, and nothing advances until this one is saved or you pick the saved one again.'
            : ''}
      </p>
      {(failedProfile !== null || failedUsage !== null) && (
        <button type="button" className="ry-button-quiet" onClick={retry} disabled={busy}>
          Retry
        </button>
      )}
      {readFailed && (
        <div className="ry-actions">
          <p role="alert" className="ry-status" data-profile-read-error>
            Your saved answer could not be read. Nothing is lost: try again to open the tour it recommends.
          </p>
          <button type="button" className="ry-button-quiet" data-profile-read-retry onClick={readAgain}>
            Try again
          </button>
        </div>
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
