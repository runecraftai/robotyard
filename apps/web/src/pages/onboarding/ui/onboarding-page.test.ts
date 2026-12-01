import { describe, expect, it } from 'vitest';

import { configurationAlreadyWritten, firstRunSurface, onboardingReadFailure } from './onboarding-page.tsx';

/**
 * R10: the first run's configuration write is the DAEMON's fact. A reload after
 * "Finish the configuration" used to offer the write again (the page only knew
 * its own mutation), the daemon refused the second write, and the owner was
 * stranded on a dead end. These are the inputs the page may decide from.
 */
describe('the first run knows the configuration was already written', () => {
  const seen = (over: Partial<Parameters<typeof configurationAlreadyWritten>[0]> = {}) =>
    configurationAlreadyWritten({ firstRun: true, setupStatus: 'idle', setupCode: null, ...over });

  it('offers the write while the daemon reports a first run', () => {
    expect(seen()).toBe(false);
  });

  it('does not offer it once the daemon reports the configuration file exists (a reload after Finish)', () => {
    expect(seen({ firstRun: false })).toBe(true);
  });

  it('does not offer it again on the page that wrote it', () => {
    expect(seen({ setupStatus: 'success' })).toBe(true);
  });

  it('treats the daemon’s already-configured refusal as written, not as a failure', () => {
    expect(seen({ setupStatus: 'error', setupCode: 'setup_already_configured' })).toBe(true);
    // Any other refusal keeps the step on screen with its reason: the write did not land.
    expect(seen({ setupStatus: 'error', setupCode: 'no_provider' })).toBe(false);
    expect(seen({ setupStatus: 'error', setupCode: 'setup_failed' })).toBe(false);
  });
});

/**
 * 32: installation written is not the seat saved. The write opens the existing
 * Sheet; only the seat's own marker opens the welcome.
 */
describe('the surface a finished first run opens', () => {
  it('opens the welcome only from the saved seat', () => {
    expect(firstRunSurface({ seatConfigured: true, installationWritten: true })).toBe('welcome');
  });

  it('opens the existing Sheet when only the installation was written', () => {
    expect(firstRunSurface({ seatConfigured: false, installationWritten: true })).toBe('sheet');
  });

  it('decides nothing while the first run is still open', () => {
    expect(firstRunSurface({ seatConfigured: false, installationWritten: false })).toBeNull();
  });
});

describe('the onboarding’s gating reads own their failure', () => {
  it('says a failed session read instead of spinning on "Loading…"', () => {
    expect(onboardingReadFailure({ sessionFailed: true, signedIn: false, stateFailed: false })).toBe('session');
  });

  it('never reads a failed seat or capabilities read as "not configured"', () => {
    // That reading reopened the Sheet (or the first-run questions) over a seat
    // that may be saved; it is a failure with a retry now (criterion 32).
    expect(onboardingReadFailure({ sessionFailed: false, signedIn: true, stateFailed: true })).toBe('state');
  });

  it('asks nothing of a signed-out browser beyond who it is', () => {
    expect(onboardingReadFailure({ sessionFailed: false, signedIn: false, stateFailed: true })).toBeNull();
    expect(onboardingReadFailure({ sessionFailed: false, signedIn: true, stateFailed: false })).toBeNull();
  });
});
