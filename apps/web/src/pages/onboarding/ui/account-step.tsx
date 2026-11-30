import { useState } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';

import { ApiError } from '../../../shared/api/index.ts';
import { sessionQuery } from '../../session/index.ts';
import {
  accountDraftProblem,
  accountNameFrom,
  looksLikeEmail,
  setupAccountMutation,
} from '../index.ts';

/**
 * "Create your local account" (Timon's `steps/account.tsx`, with the one agreed
 * difference: this account is local). One column — first name, email, password
 * twice — and the same validation: eight characters, the two entries must
 * match, and a blank first name takes the address's own name. No code, no
 * mailbox: the daemon returns `201` and the browser is signed in.
 */
export function AccountStep({ onDone }: { onDone: () => void }) {
  const session = useQuery(sessionQuery());
  const setup = useMutation(setupAccountMutation());
  const [draft, setDraft] = useState({ name: '', email: '', password: '', confirm: '', setupToken: '' });
  const [shown, setShown] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const set = (field: keyof typeof draft) => (event: { target: { value: string } }) => {
    setDraft((current) => ({ ...current, [field]: event.target.value }));
  };
  const me = session.data;
  const needsToken = me?.setupRequiresToken === true;
  const email = draft.email.trim();
  const problem = accountDraftProblem(draft.password, draft.confirm);
  const ready =
    looksLikeEmail(email) &&
    problem === null &&
    (!needsToken || draft.setupToken.trim() !== '');
  const line =
    problem === 'mismatch'
      ? 'The two passwords don\u2019t match.'
      : problem === 'short'
        ? 'At least 8 characters.'
        : failure;

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (!ready || setup.isPending) return;
    setFailure(null);
    try {
      await setup.mutateAsync({
        email,
        name: accountNameFrom(draft.name, email),
        password: draft.password,
        ...(needsToken ? { setupToken: draft.setupToken.trim() } : {}),
      });
      onDone();
    } catch (error) {
      setFailure(
        error instanceof ApiError
          ? error.code === 'setup_fields_required'
            ? `Password: at least 8 characters.`
            : error.message
          : 'The account could not be created.',
      );
    }
  };
  return (
    <section className="ry-column" data-onboarding-step="account" aria-busy={setup.isPending}>
      <h1 className="ry-title">Create your local account</h1>
      <p className="ry-subtitle">You sign in to RobotYard with it. You are its administrator.</p>
      <form noValidate className="ry-form" onSubmit={(event) => void submit(event)}>
        <div className="ry-field">
          <label className="ry-label" htmlFor="account-name">
            First name
          </label>
          <input
            id="account-name"
            autoFocus
            autoComplete="given-name"
            value={draft.name}
            onChange={set('name')}
            aria-describedby="account-name-hint"
          />
          <p id="account-name-hint" className="ry-hint">
            So your agents call you by your first name.
          </p>
        </div>
        <div className="ry-field">
          <label className="ry-label" htmlFor="account-email">
            Email
          </label>
          <input
            id="account-email"
            type="email"
            required
            autoComplete="username"
            placeholder="you@example.com"
            value={draft.email}
            onChange={set('email')}
            aria-describedby="account-email-hint"
          />
          <p id="account-email-hint" className="ry-hint">
            Used to sign in on this machine. No code is sent: the address stays local.
          </p>
        </div>
        <div className="ry-field">
          <label className="ry-label" htmlFor="account-password">
            Password
          </label>
          <input
            id="account-password"
            type={shown ? 'text' : 'password'}
            required
            autoComplete="new-password"
            value={draft.password}
            onChange={set('password')}
          />
        </div>
        <div className="ry-field">
          <label className="ry-label" htmlFor="account-confirm">
            Confirm the password
          </label>
          <input
            id="account-confirm"
            type={shown ? 'text' : 'password'}
            required
            autoComplete="new-password"
            aria-invalid={problem !== null}
            value={draft.confirm}
            onChange={set('confirm')}
          />
        </div>
        {needsToken && (
          <div className="ry-field">
            <label className="ry-label" htmlFor="account-token">
              Setup token
            </label>
            <input
              id="account-token"
              type="password"
              required
              autoComplete="off"
              value={draft.setupToken}
              onChange={set('setupToken')}
            />
            <p className="ry-hint">
              This listener is reachable from the network, so it asks for the one-time token printed by{' '}
              <code>robot setup-token</code> on this machine.
            </p>
          </div>
        )}
        <p role="status" aria-live="polite" className="ry-status">
          {line}
        </p>
        <button type="submit" className="ry-button" disabled={!ready || setup.isPending}>
          {setup.isPending ? 'Creating your account…' : 'Create my account'}
        </button>
      </form>
      <div className="ry-actions">
        <button type="button" className="ry-link-button" onClick={() => setShown((value) => !value)}>
          {shown ? 'Hide the password' : 'Show the password'}
        </button>
      </div>
      <p className="ry-note">
        Your account and password stay on this computer. RobotYard sends no email, no usage statistics and no
        lead: during onboarding, only the provider you choose receives any traffic.
      </p>
    </section>
  );
}
