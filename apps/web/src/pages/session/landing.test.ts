import type { MeResponse } from '@robotyard/contracts';
import { describe, expect, it } from 'vitest';

import { entryRedirect, entryState, signedInLanding } from './landing.ts';

/** The two answers the daemon actually gives a fresh and a configured home. */
const fresh: MeResponse = {
  user: null,
  needsSetup: true,
  setupRequiresToken: false,
  setupRequiresLicense: false,
  setupRequiresEmailCode: false,
  prefs: { scheme: 'dark' },
  emailUnverified: false,
};

const owner: MeResponse = {
  user: {
    id: 'u-1',
    email: 'owner@example.com',
    name: 'Owner',
    status: 'active',
    is_superadmin: true,
    created_at: '2026-11-28T10:00:00.000Z',
    last_login_at: null,
    avatar_url: null,
  },
  needsSetup: false,
  setupRequiresToken: false,
  setupRequiresLicense: false,
  setupRequiresEmailCode: false,
  prefs: { scheme: 'dark' },
  emailUnverified: false,
};

const signedOutSetUp: MeResponse = { ...fresh, needsSetup: false };

describe('the entry decision', () => {
  it('lands a fresh local home on the onboarding, never on a board', () => {
    expect(entryRedirect(fresh, '/')).toBe('/onboarding');
  });

  it('sends an installation with an account and no session to the local sign-in', () => {
    expect(entryRedirect(signedOutSetUp, '/')).toBe('/login');
    expect(entryRedirect(signedOutSetUp, '/bots')).toBe('/login');
    expect(entryRedirect(signedOutSetUp, '/setup/agent')).toBe('/login');
  });

  it('leaves the signed-in root to the seat’s own landing decision', () => {
    // `signedInLanding` decides it from `firstRun` and the seat marker: the
    // welcome only once the seat is saved (criterion 32).
    expect(entryRedirect(owner, '/')).toBeNull();
  });

  it('returns a valid sign-in to the unfinished step, or the same conversation when complete', () => {
    // The onboarding views read the daemon's state: an unfinished flow resumes
    // at its reachable step, a complete one immediately reopens the welcome.
    expect(entryRedirect(owner, '/login')).toBe('/onboarding');
    expect(entryRedirect(fresh, '/login')).toBeNull();
  });

  it('leaves the onboarding and the recovery sheet to their own state', () => {
    expect(entryRedirect(owner, '/onboarding')).toBeNull();
    expect(entryRedirect(owner, '/setup/agent')).toBeNull();
    expect(entryRedirect(fresh, '/onboarding')).toBeNull();
  });

  it('has no decision for a path that is not a document of this slice', () => {
    expect(entryRedirect(owner, '/anything-else')).toBeNull();
  });
});

describe('the signed-in landing', () => {
  it('lands a signed-in owner whose first run is unfinished on the onboarding, not on the welcome', () => {
    // `firstRun` is the daemon's `timon.config.json` fact. While it is true the
    // onboarding resumes the earliest unfinished step in the amended order — a
    // missing service step included — so `/bots` is not the landing.
    expect(signedInLanding({ firstRun: true, seatConfigured: false })).toBe('/onboarding');
  });

  it('lands a finished installation on the main agent’s welcome', () => {
    expect(signedInLanding({ firstRun: false, seatConfigured: true })).toBe('/bots');
  });

  it('keeps an unsaved seat on the onboarding, never on the not-configured board', () => {
    // The installation write is not the seat saved: this is the direct-root entry
    // of criterion 32, which used to bypass the recommended Sheet for `/bots`.
    expect(signedInLanding({ firstRun: false, seatConfigured: false })).toBe('/onboarding');
  });
});

describe('what the root entry shows', () => {
  it('says a failed read out loud instead of loading forever', () => {
    // The seat read is the added one: a refusal used to leave `data === undefined`
    // and the entry spun on "Opening RobotYard…" with no retry (criterion 32).
    expect(entryState({ session: owner, capabilities: { firstRun: false }, seat: undefined, failed: true }))
      .toEqual({ kind: 'error' });
    // The same for the two reads before it: a dropped answer is not a loading one.
    expect(entryState({ session: undefined, capabilities: undefined, seat: undefined, failed: true }))
      .toEqual({ kind: 'error' });
  });

  it('loads only while the reads are really outstanding', () => {
    expect(entryState({ session: undefined, capabilities: undefined, seat: undefined, failed: false })).toEqual({ kind: 'loading' });
    expect(entryState({ session: owner, capabilities: undefined, seat: undefined, failed: false })).toEqual({ kind: 'loading' });
    expect(entryState({ session: owner, capabilities: { firstRun: false }, seat: undefined, failed: false })).toEqual({ kind: 'loading' });
  });

  it('resolves to the saved recommendation’s landing once the retried read answers', () => {
    // What the retry produces: the installation is written and the seat is not
    // saved, so the entry reopens the onboarding — which draws the Sheet with the
    // saved profile's own recommendation.
    expect(entryState({ session: owner, capabilities: { firstRun: false }, seat: { configured: false }, failed: false }))
      .toEqual({ kind: 'navigate', to: '/onboarding' });
    // A saved seat is the welcome, and a fresh home or a signed-out one is
    // decided exactly as before.
    expect(entryState({ session: owner, capabilities: { firstRun: false }, seat: { configured: true }, failed: false }))
      .toEqual({ kind: 'navigate', to: '/bots' });
    expect(entryState({ session: owner, capabilities: { firstRun: true }, seat: { configured: false }, failed: false }))
      .toEqual({ kind: 'navigate', to: '/onboarding' });
    expect(entryState({ session: fresh, capabilities: undefined, seat: undefined, failed: false }))
      .toEqual({ kind: 'navigate', to: '/onboarding' });
    expect(entryState({ session: signedOutSetUp, capabilities: undefined, seat: undefined, failed: false }))
      .toEqual({ kind: 'navigate', to: '/login' });
  });
});
