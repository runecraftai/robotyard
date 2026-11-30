import { useState } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';

import { ApiError } from '../../../shared/api/index.ts';
import { entryRedirect, sessionQuery } from '../../session/index.ts';
import { loginMutation } from '../index.ts';

/**
 * Local sign-in (Timon's sign-in screen, with the local account): the same form
 * behaviour, no emailed recovery that could not work. A bad password and an
 * unknown address read the same; a throttled attempt shows the wait, never
 * whether the account exists.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const session = useQuery(sessionQuery());
  const signIn = useMutation(loginMutation());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const error = signIn.error;

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (signIn.isPending) return;
    setFailure(null);
    try {
      await signIn.mutateAsync({ email: email.trim(), password });
      // The onboarding views read the daemon's state and resume the unfinished
      // step, or reopen the same welcome conversation when the flow is complete.
      await navigate({ to: '/onboarding' });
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
    <section className="ry-column">
      <h1 className="ry-title">Welcome back</h1>
      <p className="ry-subtitle">
        {error instanceof ApiError && error.status === 401
          ? 'The email and password did not match. Your account and its password stay on this computer.'
          : 'Sign in with the account this installation holds.'}
      </p>
      <form className="ry-form" onSubmit={(event) => void submit(event)} noValidate>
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
        <button type="submit" className="ry-button" disabled={signIn.isPending || email.trim() === '' || password === ''}>
          {signIn.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="ry-note">
        There is no password email: this account is local. If you lost the password, a terminal on this machine can
        reset it.
      </p>
      <div className="ry-actions">
        <Link className="ry-link-button" to="/onboarding">
          Finish setting up this machine
        </Link>
      </div>
    </section>
  );
}
