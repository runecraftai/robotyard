/**
 * The account form's rules, kept as plain functions so the browser test can
 * exercise them without a DOM. They are Timon's (`components/auth/auth-form`):
 * eight characters minimum, the two entries must match, and a blank first name
 * falls back to the part of the address before the `@`.
 */
export const MIN_PASSWORD = 8;

/** `short` and `mismatch` are the two lines the account step shows under the fields. */
export type AccountDraftProblem = 'short' | 'mismatch' | null;

export function accountDraftProblem(password: string, confirm: string): AccountDraftProblem {
  // Nothing typed yet: no line under the fields, as the screen opens.
  if (password === '' && confirm === '') return null;
  // A typed password and an empty confirmation are not a match; nor is any pair that differs.
  if (password !== confirm) return 'mismatch';
  return password.length < MIN_PASSWORD ? 'short' : null;
}

/** What the daemon receives: the address's own name when the field was left blank. */
export function accountNameFrom(name: string, email: string): string {
  const trimmed = name.trim();
  if (trimmed !== '') return trimmed;
  const at = email.indexOf('@');
  return at > 0 ? email.slice(0, at) : email.trim();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function looksLikeEmail(email: string): boolean {
  return EMAIL.test(email.trim());
}
