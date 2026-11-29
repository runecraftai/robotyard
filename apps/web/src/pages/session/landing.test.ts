import type { MeResponse } from '@robotyard/contracts';
import { describe, expect, it } from 'vitest';

import { entryRedirect } from './landing.ts';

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

  it('takes a signed-in owner to the main agent welcome', () => {
    expect(entryRedirect(owner, '/')).toBe('/bots');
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
