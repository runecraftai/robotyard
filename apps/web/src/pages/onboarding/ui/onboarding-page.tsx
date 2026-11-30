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
import { agentViewFor } from '../onboarding-profile.ts';
import { ProfileStep } from './profile-step.tsx';
import { ProviderStep, providerReadiness } from './provider-step.tsx';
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
  const [providerModel, setProviderModel] = useState<string | null>(null);
  const [serviceInstalled, setServiceInstalled] = useState(false);
  // The entry's own memory, never storage: the splash precedes the account on a
  // fresh home, Back returns to it, and the draft survives that round trip in
  // this tab only. A reload on the allowed `?step=account` reopens the form empty.
  const [phase, setPhase] = useState<'splash' | 'account'>(() => requestedStep() === 'account' ? 'account' : 'splash');
  // The tail of the walk: the provider answer opens the profile (S2's own
  // screen), and the profile's Continue is what writes the configuration. The
  // configuration card is a state of this page, never a durable flag.
  const [screen, setScreen] = useState<'provider' | 'profile'>('provider');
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
    window.history.replaceState(window.history.state, '', '/onboarding');
  };

  // Already ready on load (a reload after Connect, criterion 6): the provider is
  // still the choice being continued, so the configuration write is NOT skipped
  // (R7). `providerModel` is the Continue answer; here it is the readiness one.
  // Seeded ONCE, when the first answers land: a Connect that flips readiness while
  // the page is mounted still shows its ready card (`[data-continue]`) instead of
  // jumping past it.
  const readyModel = providerReadiness({
    accounts: accounts.data?.accounts ?? [],
    catalog: catalog.data?.backends ?? [],
  });
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    if (accounts.data === undefined || catalog.data === undefined) return;
    seeded.current = true;
    if (readyModel.kind === 'ready') setProviderModel(readyModel.model);
  }, [readyModel, accounts.data, catalog.data]);

  const configured = main.data?.configured === true;
  // A registered unit whose off-session answer the machine read; the mode file
  // is not the gate (a pre-existing enabled unit counts, a stale one does not).
  const serviceReady = serviceInstalled || servicePrepared(service.data);
  const first = firstOnboardingStep({
    signedIn,
    needsSetup: me.data?.needsSetup === true,
    serviceInstalled: serviceReady,
    servicePending: service.isPending,
    service: service.data,
  });
  useEffect(() => {
    // The welcome is only the next step once the service step is behind it.
    if (configured && first === 'ready') void navigate({ to: '/bots' });
  }, [configured, first, navigate]);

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
          onDone={(verified) => {
            // Only the machine's own verified answer moves the step on: a 200
            // from the install is not registration, and the mode file is not
            // the gate either.
            if (servicePrepared(verified)) setServiceInstalled(true);
            void service.refetch();
          }}
        />
      </OnboardingShell>
    );
  }

  if (configured) {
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

  // The provider card stays until the owner answers it. `providerModel` is that
  // answer (Continue, or the readiness the page loaded with); it opens the
  // Profile, and the Profile's Continue is what writes the configuration —
  // never the sheet, and never a skip of it (R7).
  if (providerModel === null || screen === 'provider') {
    return (
      <ProviderStep
        onReady={(model) => {
          setProviderModel(model);
          setBlockedProvider(false);
          setScreen('profile');
        }}
        onExplore={() => {
          setBlockedProvider(false);
          setScreen('profile');
        }}
      />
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

  if (screen === 'profile' && configuring === 'idle' && !configurationWritten) {
    return (
      <OnboardingShell step="profile" dots={progressDots('profile')} canGoBack onBack={() => setScreen('provider')}>
        <ProfileStep
          onContinue={() => {
            // Exploring without a usable provider saves the profile but never
            // pretends readiness: the card sends the owner back to the provider.
            if (providerModel === null) setBlockedProvider(true);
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

  if (!configurationWritten) {
    if (configuring === 'idle' || configuring === 'writing') {
      return (
        <section className="ry-column" data-onboarding-step="apply-setup" aria-busy={configuring === 'writing'}>
          <h1 className="ry-title">One last thing.</h1>
          <p className="ry-subtitle">
            RobotYard will write the configuration for this machine: {providerModel} as the provider, the service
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

  return (
    <AgentStep
      mode="onboarding"
      recommendedView={agentViewFor(savedProfile.data?.profile ?? null)}
      onDone={() => void navigate({ to: '/bots' })}
    />
  );
}
