import { describe, expect, it } from 'vitest';

import { accountDraftProblem, accountNameFrom, looksLikeEmail } from './account-draft.ts';

describe('the account form', () => {
  it('refuses seven characters and passes eight', () => {
    expect(accountDraftProblem('seven77', 'seven77')).toBe('short');
    expect(accountDraftProblem('eight888', 'eight888')).toBeNull();
  });

  it('refuses two different entries and keeps the refusal while the second is shorter', () => {
    expect(accountDraftProblem('eight888', 'eight889')).toBe('mismatch');
    expect(accountDraftProblem('eight888', 'eigh')).toBe('mismatch');
  });

  it('says nothing before anything is typed, and refuses an empty confirmation', () => {
    expect(accountDraftProblem('', '')).toBeNull();
    expect(accountDraftProblem('eight888', '')).toBe('mismatch');
  });

  it('takes the address own name when the first name is blank', () => {
    expect(accountNameFrom('   ', 'owner@example.com')).toBe('owner');
    expect(accountNameFrom('Ada', 'owner@example.com')).toBe('Ada');
  });

  it('recognises the addresses the daemon accepts', () => {
    expect(looksLikeEmail('owner@example.com')).toBe(true);
    expect(looksLikeEmail('not-an-address')).toBe(false);
  });
});
