import { useEffect, useRef, useState } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';

import { sessionQuery } from '../../session/index.ts';
import { ApiError } from '../../../shared/api/index.ts';
import {
  applySetupMutation,
  capabilitiesQuery,
  mainAgentQuery,
  providerAccountsQuery,
  providerCatalogQuery,
  serviceStatusQuery,
} from '../index.ts';

import { firstOnboardingStep } from '../onboarding-order.ts';

import { AccountStep } from './account-step.tsx';
import { AgentStep } from './agent-step.tsx';
import { ProviderStep, providerReadiness } from './provider-step.tsx';
import { ServiceStep } from './service-step.tsx';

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
  const capabilities = useQuery(capabilitiesQuery(signedIn));
  const setup = useMutation(applySetupMutation());
  const [providerModel, setProviderModel] = useState<string | null>(null);
  const [serviceInstalled, setServiceInstalled] = useState(false);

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
  const serviceReady = serviceInstalled || service.data?.installed === true;
  const first = firstOnboardingStep({
    signedIn,
    needsSetup: me.data?.needsSetup === true,
    serviceInstalled: serviceReady,
    servicePending: service.isPending,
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

  if (first === 'account') return <AccountStep onDone={() => void me.refetch()} />;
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
      <ServiceStep
        onDone={(status) => {
          // The unit is registered even when the running daemon still holds
          // the old port, so the answer, not a later read, moves the step on.
          if (status.installed === true) setServiceInstalled(true);
          void service.refetch();
        }}
      />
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
  // answer (Continue, or the readiness the page loaded with): once set, the
  // configuration write is next — never the sheet, and never a skip of it (R7).
  if (providerModel === null) {
    return <ProviderStep onReady={(model) => setProviderModel(model)} />;
  }

  if (providerModel !== null && !configurationWritten) {
    // The configuration write closes the first run and is what lets the welcome
    // exist; it happens once, on the owner's Continue, and a refusal keeps the
    // provider step on screen with its reason.
    return (
      <section className="ry-column" data-onboarding-step="apply-setup">
        <h1 className="ry-title">One last thing.</h1>
        <p className="ry-subtitle">
          RobotYard will write the configuration for this machine: {providerModel} as the provider, the service
          you chose, and no Next server.
        </p>
        <div className="ry-actions">
          <button type="button" className="ry-button" onClick={() => void setup.mutateAsync()} disabled={setup.isPending}>
            {setup.isPending ? 'Writing the configuration…' : 'Finish the configuration'}
          </button>
        </div>
        <p role="status" aria-live="polite" className="ry-status">
          {setup.error === null ? '' : 'The configuration could not be written. Try again — the provider stays selected.'}
        </p>
      </section>
    );
  }

  return <AgentStep mode="onboarding" onDone={() => void navigate({ to: '/bots' })} />;
}
