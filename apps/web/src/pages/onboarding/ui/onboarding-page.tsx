import { useEffect, useRef, useState } from 'react';

import { clearFirstRunScheme, currentScheme, readFirstRunScheme } from '../../../shared/i18n/locale.ts';

import { useMutation, useQuery } from '@tanstack/react-query';

import { SELECTED_PROVIDER } from '@robotyard/contracts';
import { Link, useNavigate } from '@tanstack/react-router';

import { sessionQuery } from '../../session/index.ts';
import { ApiError } from '../../../shared/api/index.ts';
import {
  applySetupMutation,
  capabilitiesQuery,
  mainAgentQuery,
  providerAccountsQuery,
  onboardingProfileQuery,
  providerCatalogQuery,
  serviceStatusQuery,
} from '../index.ts';

import { firstOnboardingStep, progressDots } from '../onboarding-order.ts';
import { servicePrepared } from '../service-preparation.ts';
import { emptyAccountDraft, type AccountDraft } from '../account-draft.ts';

import { AccountStep } from './account-step.tsx';
import { SplashStep } from './splash-step.tsx';
import { AgentStep } from './agent-step.tsx';
import { sheetEntry } from '../onboarding-profile.ts';
import { ProfileStep } from './profile-step.tsx';
import { ProviderStep, type ProviderAnswer } from './provider-step.tsx';
import { OnboardingShell } from './onboarding-shell.tsx';
import { ServiceStep } from './service-step.tsx';

/** The `?step=` suggestion the URL carries, read once at mount. */
function requestedStep(): string | null {
  return typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('step');
}

/**
 * Whether the first run's configuration write already happened, decided from the
 * daemon's answers and never from this page's own mutation history: `firstRun`
 * is `false` exactly while `timon.config.json` exists. A reload (or a second tab)
 * after the write must go on to the sheet instead of offering the write again —
 * the daemon refuses a second one, and that dead end stranded the owner (R10).
 * `setup_already_configured` is that same refusal, so it means the same thing.
 */
export function configurationAlreadyWritten(seen: {
  firstRun: boolean | undefined;
  setupStatus: string;
  setupCode: string | null;
}): boolean {
  return seen.firstRun === false || seen.setupStatus === 'success' || seen.setupCode === 'setup_already_configured';
}

/**
 * Where a finished first run lands, from two durable facts the daemon answers
 * separately. `installationWritten` is `timon.config.json` existing; the seat's
 * own marker is `mainAgent.configured`. Only the seat opens the welcome: the
 * write alone opens the existing Sheet, because installing is not the same as
 * saving the seat (criterion 32). `null` means the first run is still open.
 */
export type FirstRunSurface = 'welcome' | 'sheet';

export function firstRunSurface(seen: {
  seatConfigured: boolean;
  installationWritten: boolean;
}): FirstRunSurface | null {
  if (seen.seatConfigured) return 'welcome';
  if (seen.installationWritten) return 'sheet';
  return null;
}

/**
 * Which of the onboarding's gating reads failed, in the order the page needs
 * them: who is signed in, then the two durable facts (`firstRun` and the seat's
 * marker) that decide between the first-run questions, the Sheet and the
 * welcome. `retry: false` is the client's default, so a failed read never
 * answers by itself: read as "pending" it left a spinner up for good, and read
 * as "not configured" it reopened first-run screens over a configuration that
 * may be written (criterion 32). Either is now an explicit failure with a retry.
 */
export type OnboardingReadFailure = 'session' | 'state' | null;

export function onboardingReadFailure(seen: {
  sessionFailed: boolean;
  signedIn: boolean;
  /** The capabilities or the main seat read failed. */
  stateFailed: boolean;
}): OnboardingReadFailure {
  if (seen.sessionFailed) return 'session';
  if (seen.signedIn && seen.stateFailed) return 'state';
  return null;
}

const READ_FAILURE_COPY = {
  session: 'The daemon did not answer who is signed in. Nothing is lost: try again.',
  state: 'The daemon did not answer where this setup stands. Nothing is lost: try again and the step it is really at opens.',
  profile: 'Your saved answer could not be read. Nothing is lost: try again to open the tour it recommends.',
} as const;

/**
 * A gating read that failed: said, with the one retry that reads it again. The
 * recovery door (`setup-agent-page.tsx`) uses the same one for its profile read.
 */
export function ReadFailure({ what, retrying, onRetry }: { what: keyof typeof READ_FAILURE_COPY; retrying: boolean; onRetry: () => void }) {
  return (
    <section className="ry-column" data-onboarding-read-error={what}>
      <h1 className="ry-title">{what === 'profile' ? 'The main agent could not be opened.' : 'RobotYard could not be opened.'}</h1>
      <p className="ry-subtitle" role="alert">
        {READ_FAILURE_COPY[what]}
      </p>
      <div className="ry-actions">
        <button type="button" className="ry-button" data-onboarding-retry onClick={onRetry} disabled={retrying}>
          {retrying ? 'Trying again…' : 'Try again'}
        </button>
      </div>
    </section>
  );
}

/**
 * The first-run flow of slice S1, in the amended order of the Commander's
 * decision of 2026-11-29 (`onboarding-order.ts`): the local account, the service
 * question, the provider, the main seat's sheet — then the welcome.
 *
 * Which step is on screen is decided by the daemon's answers, never by the URL:
 * `?step=` suggests where the owner meant to go, and is honoured only when the
 * state allows it. A reload after the account landed continues at the service;
 * a reload during the sheet reopens the same named seat.
 */
export function OnboardingPage() {
  const navigate = useNavigate();
  const me = useQuery(sessionQuery());
  const signedIn = me.data?.user != null;
  // The service answer is read only once a session exists: the step is signed-in
  // by the Surface, so a fresh owner must not meet it at all.
  const service = useQuery(serviceStatusQuery(signedIn));
  const accounts = useQuery(providerAccountsQuery(signedIn));
  const catalog = useQuery(providerCatalogQuery(signedIn));
  const main = useQuery(mainAgentQuery(signedIn));
  const savedProfile = useQuery(onboardingProfileQuery(signedIn));
  const capabilities = useQuery(capabilitiesQuery(signedIn));
  const setup = useMutation(applySetupMutation());
  // The owner's own answer on the provider step, and nothing else: `ready` is a
  // Continue over current evidence, `explore` is "Anyway"/Local. A remembered
  // model or a page-load readiness never stands in for that click.
  const [providerAnswer, setProviderAnswer] = useState<ProviderAnswer | null>(null);
  // The provider step's own branch, reported up so the one Back control can be
  // offered exactly where it is eligible (criteria 29/30).
  const [providerView, setProviderView] = useState<'fork' | 'plan' | 'local'>('fork');
  // Whether Background was really asked in this run: a unit the machine already
  // confirmed skips the question, and a skipped step is not an eligible Back.
  const [backgroundAsked, setBackgroundAsked] = useState(false);
  // The provider's guarded exit: every leave goes through its cancellation, so
  // the shell Back cannot outrun an attempt the card still holds (criterion 30).
  const providerExit = useRef<(() => Promise<void>) | null>(null);
  // The entry's own memory, never storage: the splash precedes the account on a
  // fresh home, Back returns to it, and the draft survives that round trip in
  // this tab only. A reload on the allowed `?step=account` reopens the form empty.
  const [phase, setPhase] = useState<'splash' | 'account'>(() => requestedStep() === 'account' ? 'account' : 'splash');
  // The tail of the walk: the provider answer opens the profile (S2's own
  // screen), and the profile's Continue is what writes the configuration. The
  // configuration card is a state of this page, never a durable flag. `service`
  // is the Background step reopened by the provider shell's Back.
  const [screen, setScreen] = useState<'provider' | 'service' | 'profile'>('provider');
  const [configuring, setConfiguring] = useState<'idle' | 'writing' | 'failed'>('idle');
  // The profile was reached with "Continue anyway" or the Local branch: it is
  // usable (both choices save), but the configuration and the welcome are not.
  const [blockedProvider, setBlockedProvider] = useState(false);
  const [draft, setDraft] = useState<AccountDraft>(emptyAccountDraft);
  const [passwordShown, setPasswordShown] = useState(false);

  const toAccount = (): void => {
    setPhase('account');
    window.history.replaceState(window.history.state, '', '/onboarding?step=account');
  };
  const toSplash = (): void => {
    setPhase('splash');
    // The one-time setup proof does not survive leaving the form: it is a claim
    // about this attempt, not part of the draft (U1's clear-on-leave).
    setDraft((current) => ({ ...current, setupToken: '' }));
    window.history.replaceState(window.history.state, '', '/onboarding');
  };

  // The seat saved is the daemon's `configured` marker; the installation written
  // is `firstRun:false`. They are different transitions and different surfaces.
  const seatConfigured = main.data?.configured === true;
  const installationWritten = capabilities.data?.firstRun === false;
  // A registered unit the machine confirmed stops with the session; the mode
  // file is not the gate (a pre-existing enabled unit counts, a stale one does
  // not), and the query is the only path to it.
  const serviceReady = servicePrepared(service.data);
  const first = firstOnboardingStep({
    signedIn,
    needsSetup: me.data?.needsSetup === true,
    serviceInstalled: serviceReady,
    servicePending: service.isPending,
    service: service.data,
    // Durable facts first: a returning owner whose configuration is written must
    // not meet the first-run service question again (door 3).
    configured: seatConfigured || installationWritten,
    configuredPending: signedIn && (capabilities.isPending || main.isPending),
  });
  useEffect(() => {
    // The welcome is only the next step once the seat itself is saved.
    if (seatConfigured && first === 'ready') void navigate({ to: '/bots' });
  }, [seatConfigured, first, navigate]);
  useEffect(() => {
    if (first === 'service') setBackgroundAsked(true);
  }, [first]);

  const readFailure = onboardingReadFailure({
    sessionFailed: me.isError,
    signedIn,
    stateFailed: capabilities.isError || main.isError,
  });
  if (readFailure === 'session') {
    return <ReadFailure what="session" retrying={me.isFetching} onRetry={() => void me.refetch()} />;
  }
  if (readFailure === 'state') {
    return (
      <ReadFailure
        what="state"
        retrying={capabilities.isFetching || main.isFetching}
        onRetry={() => {
          if (capabilities.isError) void capabilities.refetch();
          if (main.isError) void main.refetch();
        }}
      />
    );
  }

  if (me.isPending || me.data === undefined) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading…</p>
      </section>
    );
  }

  if (first === 'account') {
    if (phase === 'splash') return <SplashStep onDone={toAccount} />;
    return (
      <AccountStep
        draft={draft}
        onChange={setDraft}
        scheme={readFirstRunScheme() ?? currentScheme()}
        shown={passwordShown}
        onShown={setPasswordShown}
        onBack={toSplash}
        onDone={() => {
          // The account now holds the scheme: the anonymous preview is spent, and
          // the password-bearing draft never outlives the submit.
          clearFirstRunScheme();
          setDraft(emptyAccountDraft());
          setPasswordShown(false);
          void me.refetch();
        }}
      />
    );
  }
  if (first === 'sign-in') {
    return (
      <section className="ry-column">
        <h1 className="ry-title">Welcome back</h1>
        <p className="ry-subtitle">Sign in to this installation to continue setting it up.</p>
        <div className="ry-actions">
          <Link className="ry-button" to="/login">
            Sign in
          </Link>
        </div>
      </section>
    );
  }
  if (first === 'checking') {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Checking the machine…</p>
      </section>
    );
  }
  if (first === 'service') {
    return (
      <OnboardingShell step="background" dots={progressDots('background')} canGoBack={false}>
        <ServiceStep
          status={service.data}
          onDone={() => {
            // Only the machine's own verified answer moves the step on: a 200
            // from the install is not registration, and the mode file is not
            // the gate either. The re-read is the evidence; the step advances
            // when that answer says the unit is registered and session-scoped.
            void service.refetch();
          }}
        />
      </OnboardingShell>
    );
  }

  if (seatConfigured) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Opening your main agent…</p>
      </section>
    );
  }

  if (accounts.isPending || catalog.isPending || main.isPending || capabilities.isPending) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading your profile…</p>
      </section>
    );
  }

  // The write is the daemon's fact, not this page's mutation: once
  // `timon.config.json` exists the daemon reports `firstRun: false`, and a reload
  // (or a second tab) must go on to the sheet instead of offering the write again
  // — a second write is refused, and that dead end stranded the owner (R10). The
  // refusal of a stale tab that wrote anyway (`setup_already_configured`) means the
  // same thing: the configuration is there.
  const configurationWritten = configurationAlreadyWritten({
    firstRun: capabilities.data?.firstRun,
    setupStatus: setup.status,
    setupCode: setup.error instanceof ApiError ? setup.error.code : null,
  });
  const surface = firstRunSurface({ seatConfigured, installationWritten: configurationWritten });

  // The installation written is not the seat saved (criterion 32): the existing
  // Sheet is the next surface on this entry and on every reload of it, with the
  // saved profile's own recommendation — never `/bots`, which needs the seat.
  if (surface === 'sheet') {
    // The saved profile is the Sheet's one remaining read: a failure is said
    // with its retry, exactly as the root entry says a failed seat read.
    const entry = sheetEntry({ answer: savedProfile.data, failed: savedProfile.isError });
    if (entry.kind === 'error') {
      return <ReadFailure what="profile" retrying={savedProfile.isFetching} onRetry={() => void savedProfile.refetch()} />;
    }
    if (entry.kind === 'loading') {
      return (
        <section className="ry-column" aria-busy="true">
          <p className="ry-loading">Opening the main agent…</p>
        </section>
      );
    }
    return <AgentStep mode="onboarding" recommendedView={entry.view} onDone={() => void navigate({ to: '/bots' })} />;
  }

  // The provider card stays until the owner answers it. `providerAnswer` is that
  // answer (a Continue over current evidence, or an explicit explore); it opens
  // the Profile, and the Profile's Continue is what writes the configuration —
  // never the sheet, and never a skip of it (R7). The shared shell is the step's
  // own frame, so its dots and its Back (to Background) are the walk's.
  if (screen === 'provider') {
    return (
      <OnboardingShell
        step="provider"
        dots={progressDots('provider')}
        canGoBack={backgroundAsked || providerView !== 'fork'}
        onBack={() => void providerExit.current?.()}
      >
        <ProviderStep
          exitRef={providerExit}
          onViewChange={setProviderView}
          onLeave={() => setScreen('service')}
          onReady={(model) => {
            setProviderAnswer({ kind: 'ready', model });
            setBlockedProvider(false);
            setScreen('profile');
          }}
          onExplore={() => {
            setProviderAnswer({ kind: 'explore' });
            setBlockedProvider(false);
            setScreen('profile');
          }}
        />
      </OnboardingShell>
    );
  }

  // The Background step, reopened by the provider's Back: the registered unit is
  // shown as what the machine confirmed, and Continue returns to the provider.
  if (screen === 'service') {
    return (
      <OnboardingShell step="background" dots={progressDots('background')} canGoBack onBack={() => setScreen('provider')}>
        <ServiceStep
          status={service.data}
          onDone={() => {
            void service.refetch();
            setScreen('provider');
          }}
        />
      </OnboardingShell>
    );
  }

  const writeConfiguration = async (): Promise<void> => {
    if (setup.isPending) return;
    setScreen('profile');
    setConfiguring('writing');
    try {
      await setup.mutateAsync();
      await capabilities.refetch();
      setConfiguring('idle');
    } catch {
      setConfiguring('failed');
    }
  };

  if (screen === 'profile' && configuring === 'idle' && !configurationWritten && !blockedProvider) {
    return (
      <OnboardingShell step="profile" dots={progressDots('profile')} canGoBack onBack={() => setScreen('provider')}>
        <ProfileStep
          onContinue={() => {
            // Exploring without a usable provider saves the profile but never
            // pretends readiness: the card sends the owner back to the provider.
            if (providerAnswer === null || providerAnswer.kind === 'explore') setBlockedProvider(true);
            else void writeConfiguration();
          }}
        />
      </OnboardingShell>
    );
  }

  if (blockedProvider) {
    return (
      <section className="ry-column" data-onboarding-step="profile-blocked">
        <h1 className="ry-title">Connect the RobotYard {SELECTED_PROVIDER} account to continue.</h1>
        <p className="ry-subtitle">
          Your profile and usage answers are saved. The configured main agent and its welcome need a usable provider
          account before they can start.
        </p>
        <div className="ry-actions">
          <button
            type="button"
            className="ry-button"
            onClick={() => {
              setBlockedProvider(false);
              setScreen('provider');
            }}
          >
            Back to the provider
          </button>
        </div>
      </section>
    );
  }

  if (configuring === 'idle' || configuring === 'writing') {
    return (
      <section className="ry-column" data-onboarding-step="apply-setup" aria-busy={configuring === 'writing'}>
        <h1 className="ry-title">One last thing.</h1>
        <p className="ry-subtitle">
          RobotYard will write the configuration for this machine: {providerAnswer?.kind === 'ready' ? providerAnswer.model : SELECTED_PROVIDER} as the provider, the service
          you chose, and no Next server.
        </p>
        <div className="ry-actions">
          <button type="button" className="ry-button" onClick={() => void writeConfiguration()} disabled={setup.isPending}>
            {setup.isPending ? 'Writing the configuration…' : 'Finish the configuration'}
          </button>
        </div>
        <p role="status" aria-live="polite" className="ry-status">
          {setup.error === null ? '' : 'The configuration could not be written. Try again — your saved choices stay.'}
        </p>
      </section>
    );
  }
  return (
    <section className="ry-column" data-onboarding-step="apply-setup" data-setup="failed">
      <h1 className="ry-title">The configuration could not be written.</h1>
      <p className="ry-subtitle">Your profile and usage answers are saved. The service and the provider are checked again on retry.</p>
      <div className="ry-actions">
        <button type="button" className="ry-button" onClick={() => void writeConfiguration()} disabled={setup.isPending}>
          Try again
        </button>
      </div>
      <p role="alert" className="ry-status">
        {setup.error instanceof ApiError ? setup.error.message : 'The configuration did not land.'}
      </p>
    </section>
  );
}
