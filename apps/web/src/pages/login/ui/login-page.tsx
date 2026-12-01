import { useState, type ReactElement } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';

import { PRODUCT_NAME } from '@robotyard/contracts';

import { ApiError } from '../../../shared/api/index.ts';
import { entryRedirect, sessionQuery, signedInLanding } from '../../session/index.ts';
import { capabilitiesQuery } from '../../onboarding/index.ts';
import { loginMutation } from '../index.ts';

/**
 * Local sign-in, in the source's V8 structure: the product's mark slot above a
 * card holding the title, the fields and the one status line.
 *
 * The mark slot carries a text wordmark — the Commander's S2 decision
 * (2026-11-30), recorded as a named AD-008 delta. The slot keeps the source's
 * size, position and role, `currentColor`, and its accessible label is the
 * product's name, so a drawn mark can replace the text later without a layout
 * change. No Timon mark asset is imported.
 *
 * There is no emailed recovery: this account is local, and the recovery command
 * on this machine is the honest guidance.
 */
export function LoginPage(): ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useQuery(sessionQuery());
  const signIn = useMutation(loginMutation());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const needsSetup = session.data?.needsSetup === true;

  const submit = async (event: { preventDefault: () => void }): Promise<void> => {
    event.preventDefault();
    if (signIn.isPending) return;
    setFailure(null);
    try {
      await signIn.mutateAsync({ email: email.trim(), password });
      // A returning owner is decided by the daemon's durable fact, not by a hope
      // that the onboarding reconciles on its own: `firstRun:false` goes straight
      // to the welcome, an unfinished run to the step that is still open.
      try {
        const capabilities = await queryClient.fetchQuery(capabilitiesQuery());
        await navigate({ to: signedInLanding(capabilities.firstRun) });
      } catch {
        // The capability read failed: the onboarding re-reads it and resumes.
        await navigate({ to: '/onboarding' });
      }
    } catch (caught) {
      setFailure(
        caught instanceof ApiError
          ? caught.code === 'too_many_attempts' || caught.code === 'throttled'
            ? `Too many attempts. Try again in ${caught.retryAfterSeconds ?? 60} seconds.`
            : caught.status === 401
              ? 'That email and password do not match an account on this machine.'
              : caught.message
          : 'Sign-in failed.',
      );
    }
  };

  const landing = session.data === undefined ? null : entryRedirect(session.data, '/login');
  if (landing !== null) return <Navigate to={landing} replace />;

  return (
    <div className="ry-login">
      <div aria-hidden className="ry-onboarding-glow" />
      <div className="ry-login-shell">
        <div className="ry-login-mark">
          <span className="ry-wordmark" role="img" aria-label={PRODUCT_NAME}>
            {PRODUCT_NAME}
          </span>
        </div>
        <section className="ry-login-card">
          <h1 className="ry-login-title">Sign in</h1>
          <p className="ry-login-subtitle">Sign in with the email and password of your {PRODUCT_NAME} account.</p>
          <form className="ry-form ry-form-flush" onSubmit={(event) => void submit(event)} noValidate aria-busy={signIn.isPending}>
            <div className="ry-field">
              <label className="ry-label" htmlFor="login-email">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoFocus
                required
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="ry-field">
              <label className="ry-label" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <p role="status" aria-live="polite" className="ry-status" data-login-status>
              {failure ?? ''}
            </p>
            <button type="submit" className="ry-button ry-button-full" disabled={signIn.isPending || email.trim() === '' || password === ''}>
              {signIn.isPending ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <p className="ry-note ry-note-left">
            There is no password email: this account is local. If you lost the password, run{' '}
            <code>robot user reset-password &lt;email-or-id&gt;</code> in a terminal on this machine.
          </p>
        </section>
        {needsSetup && (
          <p className="ry-login-link">
            <Link className="ry-link-button" to="/onboarding">
              Create the first account on this machine
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
