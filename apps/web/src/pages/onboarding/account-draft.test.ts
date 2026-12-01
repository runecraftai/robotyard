import { describe, expect, it } from 'vitest';

import {
  accountDraftProblem,
  accountDraftReady,
  accountNameFrom,
  emptyAccountDraft,
  looksLikeEmail,
  MIN_PASSWORD,
} from './account-draft.ts';

describe("the account form's rules", () => {
  it('shows nothing under untouched fields', () => {
    expect(accountDraftProblem('', '')).toBeNull();
  });

  it('refuses a short password and a mismatch, as the source does', () => {
    expect(accountDraftProblem('1234567', '1234567')).toBe('short');
    expect(MIN_PASSWORD).toBe(8);
    expect(accountDraftProblem('12345678', '12345678')).toBeNull();
    expect(accountDraftProblem('12345678', '123456789')).toBe('mismatch');
    expect(accountDraftProblem('12345678', '')).toBe('mismatch');
  });

  it("falls back to the address's own name when the first name is blank", () => {
    expect(accountNameFrom('', 'ada@example.com')).toBe('ada');
    expect(accountNameFrom('   ', 'ada@example.com')).toBe('ada');
    expect(accountNameFrom('Grace', 'ada@example.com')).toBe('Grace');
    expect(accountNameFrom('', 'no-at')).toBe('no-at');
  });

  it('accepts a plausible address only', () => {
    expect(looksLikeEmail('ada@example.com')).toBe(true);
    expect(looksLikeEmail('ada@example')).toBe(false);
    expect(looksLikeEmail('ada example@x.y')).toBe(false);
  });

  it('keeps the conditional local proof conditional', () => {
    const draft = { ...emptyAccountDraft(), email: 'ada@example.com', password: '12345678', confirm: '12345678' };
    expect(accountDraftReady(draft, false)).toBe(true);
    expect(accountDraftReady(draft, true)).toBe(false);
    expect(accountDraftReady({ ...draft, setupToken: 'tok' }, true)).toBe(true);
  });
});
