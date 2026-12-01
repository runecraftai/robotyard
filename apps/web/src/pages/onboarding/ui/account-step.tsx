/**
 * "Create your local account" (the source's `steps/account.tsx`, with the one
 * agreed difference: this account is local). First name, email, password twice,
 * the local setup proof only where the listener asks for it — no code, no
 * mailbox: the daemon answers `201` and the browser is signed in.
 *
 * The draft is the page's memory and the two reveal buttons share one `shown`
 * state, as the source's do. `Back` returns to the splash; the values stay in
 * this tab's memory, never on disk.
 */
import { useRef, type ReactElement, type RefObject } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';
import { RobotHead } from 'robot-heads';

import type { ColorScheme } from '@robotyard/contracts';

import { ApiError } from '../../../shared/api/index.ts';
import { t } from '../../../shared/i18n/index.ts';
import { sessionQuery } from '../../session/index.ts';
import {
  accountDraftProblem,
  accountNameFrom,
  accountDraftReady,
  setupAccountMutation,
  type AccountDraft,
} from '../index.ts';
import { OnboardingShell } from './onboarding-shell.tsx';

type Props = {
  draft: AccountDraft;
  onChange: (draft: AccountDraft) => void;
  /** The scheme the account is created with: the first run's pick, applied already. */
  scheme: ColorScheme;
  onDone: () => void;
  onBack: () => void;
  shown: boolean;
  onShown: (shown: boolean) => void;
};

export function AccountStep({ draft, onChange, scheme, onDone, onBack, shown, onShown }: Props): ReactElement {
  const session = useQuery(sessionQuery());
  const setup = useMutation(setupAccountMutation());
  const firstReveal = useRef<HTMLButtonElement>(null);
  const secondReveal = useRef<HTMLButtonElement>(null);
  const failure = setup.error instanceof ApiError
    ? setup.error.code === 'setup_fields_required'
      ? 'Password: at least 8 characters.'
      : setup.error.message
    : setup.error === null
      ? null
      : 'The account could not be created.';

  const me = session.data;
  const needsToken = me?.setupRequiresToken === true;
  const email = draft.email.trim();
  const problem = accountDraftProblem(draft.password, draft.confirm);
  const ready = accountDraftReady(draft, needsToken);
  const line =
    problem === 'mismatch'
      ? t('onboarding.account.mismatch')
      : problem === 'short'
        ? t('onboarding.account.tooShort', { min: 8 })
        : failure;

  const set = (field: keyof AccountDraft) => (event: { target: { value: string } }) => {
    onChange({ ...draft, [field]: event.target.value });
  };

  const toggle = (button: RefObject<HTMLButtonElement | null>): void => {
    onShown(!shown);
    // The type swap must not move the reader's focus away from the control they pressed.
    button.current?.focus();
  };

  const reveal = (button: RefObject<HTMLButtonElement | null>, id: string, field: string): ReactElement => (
    <button
      ref={button}
      type="button"
      className="ry-reveal"
      aria-pressed={shown}
      aria-controls={id}
      aria-label={`${shown ? 'Hide' : 'Show'} the ${field} password`}
      title={`${shown ? 'Hide' : 'Show'} the ${field} password`}
      onClick={() => toggle(button)}
    >
      {shown ? <EyeOffIcon /> : <EyeIcon />}
    </button>
  );

  const submit = async (event: { preventDefault: () => void }): Promise<void> => {
    event.preventDefault();
    if (!ready || setup.isPending) return;
    try {
      await setup.mutateAsync({
        email,
        name: accountNameFrom(draft.name, email),
        password: draft.password,
        scheme,
        ...(needsToken ? { setupToken: draft.setupToken.trim() } : {}),
      });
      // The password never outlives the request it was sent with.
      setup.reset();
      onDone();
    } catch {
      // The mapped line is read from the mutation's own error below.
    }
  };

  return (
    <OnboardingShell step="account" dots={['current', 'todo', 'todo', 'todo']} canGoBack onBack={onBack}>
      <section className="ry-column ry-column-form" data-onboarding-step="account" aria-busy={setup.isPending}>
        {/* V4's mascot slot, populated with the approved `robot-heads` family. */}
        <div className="ry-account-mascot" aria-hidden data-account-mascot>
          <RobotHead shape="circle" color="#3fa9ff" size={56} state="idle" antenna={false} floorShadow={false} interactive={false} seed={0.2} />
        </div>
        <h1 className="ry-title">{t('onboarding.account.title')}</h1>
        <p className="ry-subtitle">{t('onboarding.account.subtitle')}</p>
        <form noValidate className="ry-form" onSubmit={(event) => void submit(event)}>
          <div className="ry-field">
            <label className="ry-label" htmlFor="account-name">
              {t('onboarding.account.name')}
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
              {t('onboarding.account.nameHint')}
            </p>
          </div>
          <div className="ry-field">
            <label className="ry-label" htmlFor="account-email">
              {t('onboarding.account.email')}
            </label>
            <input
              id="account-email"
              type="email"
              required
              autoComplete="username"
              placeholder={t('onboarding.account.emailPlaceholder')}
              value={draft.email}
              onChange={set('email')}
              aria-describedby="account-email-hint"
            />
            <p id="account-email-hint" className="ry-hint">
              {t('onboarding.account.emailHint')}
            </p>
          </div>
          <div className="ry-field">
            <label className="ry-label" htmlFor="account-password">
              {t('onboarding.account.password')}
            </label>
            <div className="ry-input-row">
              <input
                id="account-password"
                type={shown ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={draft.password}
                onChange={set('password')}
              />
              {reveal(firstReveal, 'account-password', 'account')}
            </div>
          </div>
          <div className="ry-field">
            <label className="ry-label" htmlFor="account-confirm">
              {t('onboarding.account.confirm')}
            </label>
            <div className="ry-input-row">
              <input
                id="account-confirm"
                type={shown ? 'text' : 'password'}
                required
                autoComplete="new-password"
                aria-invalid={problem !== null}
                value={draft.confirm}
                onChange={set('confirm')}
              />
              {reveal(secondReveal, 'account-confirm', 'confirmation')}
            </div>
          </div>
          {needsToken && (
            <div className="ry-field">
              <label className="ry-label" htmlFor="account-token">
                {t('onboarding.account.setupToken')}
              </label>
              <input
                id="account-token"
                type="password"
                required
                autoComplete="off"
                value={draft.setupToken}
                onChange={set('setupToken')}
              />
              <p className="ry-hint">{t('onboarding.account.setupTokenHint')}</p>
            </div>
          )}
          <p role="status" aria-live="polite" className="ry-status" data-account-status>
            {line}
          </p>
          <button type="submit" className="ry-button" disabled={!ready || setup.isPending}>
            {setup.isPending ? t('onboarding.account.creating') : t('onboarding.account.create')}
          </button>        </form>
        <p className="ry-note">{t('onboarding.account.privacy')}</p>
      </section>
    </OnboardingShell>
  );
}

function EyeIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.6-7 10-7c1.8 0 3.4.6 4.8 1.5M22 12s-3.6 7-10 7c-1.8 0-3.4-.6-4.8-1.5" />
      <path d="M3 3l18 18" />
    </svg>
  );
}
