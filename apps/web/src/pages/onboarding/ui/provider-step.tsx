/**
 * "Choose your LLM" (the source's `steps/llm.tsx`, narrowed to day one): one
 * persistent masthead — the approved `robot-heads` cast and the title — and only
 * the block under it changes in place: the fork, then the subscription branch or
 * the local guidance. The source's header stays put, so the masthead is drawn in
 * every branch.
 *
 * The subscription branch shows the selected lane's own tool state, and one
 * Connect that starts the provider's own sign-in through RobotYard. The browser
 * receives interactive hints only — a page and a one-time code — never a
 * credential, and never a paste field for a device flow. Cancel stops the
 * attempt and clears what was shown; the ONE Back control — the shell's — the
 * two exploration buttons and Continue all leave through that same cancellation,
 * so a pending attempt never outlives its controls. A refused cancellation keeps
 * the owner on the card with the refusal and a retry, and never leaves the hints
 * behind as if they still meant something.
 *
 * Readiness is fresh evidence, never a remembered answer: a Check in flight, the
 * post-sign-in re-read and the post-Check re-read all hold the card at pending,
 * so Ready and Continue exist only after the installation, the account and the
 * catalogue were read again.
 *
 * The attempt itself is one state machine (`signInPhase`): every state in which
 * the daemon may still hold a sign-in — a start still out, a start whose answer
 * never arrived, a status read that failed, a live answer — shows its own
 * Cancel, and a state the card cannot confirm says so instead of a stale hint or
 * a definitive refusal.
 *
 * `Continue anyway` (and the Local branch) explore the profile without pretending
 * the provider is ready; the real configuration and welcome stay closed until it
 * is.
 *
 * The subscription branch is the reference's bounded panel, not a document flow:
 * `.ry-provider-panel` caps the column at the stage and `.ry-cli-rows` is the one
 * scrollable pane, so the action stays at the bottom of the stage above the fold
 * (criterion 29). Any element added above the card is paid for by the rows.
 */
import { useEffect, useRef, useState, type MutableRefObject, type ReactElement } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { RobotHead, type RobotHeadShape } from 'robot-heads';

import { SELECTED_PROVIDER, isSelectedProvider, type ProviderCliInventory, type ProviderLoginView } from '@robotyard/contracts';

import { ApiError } from '../../../shared/api/index.ts';
import {
  abandonProviderLogin,
  cancelProviderLoginMutation,
  checkProviderClisMutation,
  createProviderAccountMutation,
  issueProviderLoginAttemptMutation,
  providerAccountsQuery,
  providerCatalogQuery,
  providerClisQuery,
  readLoginStatus,
  shouldPollLogin,
  startProviderLoginMutation,
} from '../index.ts';
import {
  SIGN_IN_BAND_COPY,
  START_EXIT_COPY,
  planContinue,
  planStatus,
  providerExit,
  signInBand,
  signInControls,
  signInOpen,
  signInPhase,
} from '../llm-choice.ts';
import type { LoginAttempt } from '../api/start-provider-login.ts';
import { ProviderCliCards } from './provider-cli-cards.tsx';

export type ProviderReadiness =
  | { kind: 'no-installation' }
  | { kind: 'no-account' }
  | { kind: 'not-connected'; accountId: string }
  | { kind: 'no-model'; accountId: string }
  | { kind: 'ready'; accountId: string; model: string };

/**
 * Whether the selected provider can actually run: the selected lane's CLI is on
 * this machine, an account RobotYard holds for that one lane is signed in through
 * RobotYard, and at least one model this daemon lists for THAT account instance
 * exists. Any one of those missing is not ready — the binary alone, an ambient
 * CLI sign-in or another provider's catalogue entry proves nothing.
 */
export function providerReadiness(input: {
  accounts: { id: string; instanceId: string; backend: string; ready: boolean }[];
  catalog: { id: string; defaultModel: string | null; models: { id: string }[] }[];
  inventory?: ProviderCliInventory | undefined;
}): ProviderReadiness {
  // The selected lane's own tool state, read from the machine: without the CLI
  // there is nothing to sign in and nothing to launch.
  const lane = input.inventory?.backends.find((card) => isSelectedProvider(card.provider));
  if (lane === undefined || !lane.installed) return { kind: 'no-installation' };
  const account = input.accounts.find((entry) => entry.backend === SELECTED_PROVIDER && isSelectedProvider(entry.instanceId));
  if (account === undefined) return { kind: 'no-account' };
  if (!account.ready) return { kind: 'not-connected', accountId: account.id };
  // The catalogue lists the account's instance, never the bare backend: the sheet
  // and this check read the same entry, so the saved seat is the signed-in one.
  const backend = input.catalog.find((entry) => entry.id === account.instanceId && entry.models.length > 0);
  if (backend === undefined) return { kind: 'no-model', accountId: account.id };
  // The daemon's default counts only while it is one of the listed models.
  const listed = backend.models.map((model) => model.id);
  const model = backend.defaultModel !== null && listed.includes(backend.defaultModel)
    ? backend.defaultModel
    : (listed[0] ?? '');
  if (model === '') return { kind: 'no-model', accountId: account.id };
  return { kind: 'ready', accountId: account.id, model };
}

type View = 'fork' | 'plan' | 'local';

/**
 * The owner's own answer on the provider step: a Continue over the evidence on
 * screen right then, or an explicit explore ("Continue anyway"/Local). Nothing
 * the page remembered from an earlier load is a substitute for either.
 */
export type ProviderAnswer = { kind: 'ready'; model: string } | { kind: 'explore' };

/** The row above the title: the approved cast, one head per shape. */
const MASTHEAD: readonly { shape: RobotHeadShape; colour: string; size: number }[] = [
  { shape: 'circle', colour: '#7ed957', size: 48 },
  { shape: 'square', colour: '#ff5fbf', size: 34 },
  { shape: 'rectangle', colour: '#d4a373', size: 56 },
  { shape: 'circle', colour: '#8a5a3b', size: 84 },
  { shape: 'hexagon', colour: '#a35bff', size: 62 },
  { shape: 'circle', colour: '#3fa9ff', size: 32 },
  { shape: 'rectangle', colour: '#ffc233', size: 46 },
];

/** The source's sticky header: the cast, the title, the promise — same in every branch. */
function ProviderHeader({ subtitle }: { subtitle: string }): ReactElement {
  return (
    <div className="ry-provider-header">
      <div className="ry-provider-masthead" aria-hidden data-provider-masthead>
        {MASTHEAD.map((head, index) => (
          <RobotHead
            key={index}
            shape={head.shape}
            color={head.colour}
            size={head.size}
            state="idle"
            antenna={false}
            floorShadow={false}
            interactive={false}
            seed={index / 10}
          />
        ))}
      </div>
      <h1 className="ry-provider-title">{'Choose\nyour LLM.'}</h1>
      <p className="ry-subtitle">{subtitle}</p>
    </div>
  );
}

type ProviderStepProps = {
  onReady: (model: string) => void;
  onExplore: () => void;
  /** Leave the step for Background. Called only after the cancellation settled. */
  onLeave: () => void;
  /** The branch on screen, so the page offers the one eligible Back. */
  onViewChange: (view: View) => void;
  /** The page's Back calls this: every deliberate exit runs the same guard. */
  exitRef: MutableRefObject<(() => Promise<void>) | null>;
};

export function ProviderStep({ onReady, onExplore, onLeave, onViewChange, exitRef }: ProviderStepProps): ReactElement {
  const accounts = useQuery(providerAccountsQuery());
  const catalog = useQuery(providerCatalogQuery());
  const inventory = useQuery(providerClisQuery());
  const create = useMutation(createProviderAccountMutation());
  const issue = useMutation(issueProviderLoginAttemptMutation());
  const start = useMutation(startProviderLoginMutation());
  const cancel = useMutation(cancelProviderLoginMutation());
  const check = useMutation(checkProviderClisMutation());
  const [view, setView] = useState<View>('fork');
  const [claim, setClaim] = useState<LoginAttempt | null>(null);
  // The sole prompt-bearing state. It never passes through Query or Mutation.
  const [attempt, setAttempt] = useState<ProviderLoginView>();
  const [refusal, setRefusal] = useState<string | null>(null);
  const [checkFailure, setCheckFailure] = useState<string | null>(null);
  const [cancelFailed, setCancelFailed] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [startingNow, setStarting] = useState(false);
  const [startLost, setStartLost] = useState(false);
  const [watching, setWatching] = useState(false);
  const [readingAttempt, setReadingAttempt] = useState(false);
  const [readFailedAttempt, setReadFailedAttempt] = useState(false);
  const reconciled = useRef(false);
  const active = useRef<LoginAttempt | null>(null);
  const startAbort = useRef<AbortController | null>(null);
  const reader = useRef<AbortController | null>(null);
  const cancelling = useRef(false);
  const phase = signInPhase({
    accountId: claim?.accountId ?? null, starting: startingNow,
    readFailed: readFailedAttempt, state: attempt?.state,
  });
  const controls = signInControls(phase, cancelFailed);
  const band = signInBand(phase, cancelFailed, startLost);
  const readFailed = accounts.isError || catalog.isError || inventory.isError;
  // A Check in flight and the reads it triggers are not evidence yet: the card
  // says pending and the Continue does not exist until they answer (criterion 30).
  const checking = check.isPending || refreshing;
  const reading = checking || reconciling;
  const readiness = providerReadiness({
    accounts: accounts.data?.accounts ?? [],
    catalog: catalog.data?.backends ?? [],
    inventory: inventory.data,
  });
  // A Check that came back refused or dropped is not evidence: the reads it left
  // on screen are older than the failure, so Ready and Continue go with it and
  // only a successful Check (which re-reads all three) may bring them back
  // (criterion 30).
  const verifyFailed = checkFailure !== null;
  const status = planStatus(readiness, readFailed, reading, verifyFailed);
  const model = planContinue(readiness, readFailed, reading, verifyFailed);
  const connected = attempt?.state === 'connected';
  // An attempt the card may still own: live, or started and not confirmed.
  const attemptOpen = signInOpen(phase);
  // "Anyway" appears once the screen has a real non-ready answer — not while the
  // reads are still in flight, and not while a verification could still succeed.
  const loaded = !accounts.isPending && !catalog.isPending && !inventory.isPending;
  const answered = loaded && !reading && status !== 'ready';

  useEffect(() => {
    onViewChange(view);
  }, [view, onViewChange]);

  // The sign-in turned `connected`: every attempt re-reads the three facts and
  // waits for those answers, once. Until they land the card is pending, never
  // ready from the pre-sign-in answers. A Connect that landed also clears a
  // failed Check: the three answers are exactly the evidence a Check reads, so
  // the card derives readiness from them and not from the failure before them
  // (criterion 30).
  useEffect(() => {
    if (!connected || reconciled.current) return;
    reconciled.current = true;
    setReconciling(true);
    void (async () => {
      try {
        const [accountRead, catalogRead, inventoryRead] = await Promise.all([
          accounts.refetch(),
          catalog.refetch(),
          inventory.refetch(),
        ]);
        // `refetch` resolves on a refusal too: only answers that all landed are
        // the fresh evidence that may withdraw the failed Check.
        if (!accountRead.isError && !catalogRead.isError && !inventoryRead.isError) setCheckFailure(null);
      } catch {
        // A failed re-read stays a failed read: the card shows unavailable, never
        // ready from the pre-sign-in answers.
      } finally {
        setReconciling(false);
      }
    })();
  }, [connected, accounts, catalog, inventory]);

  useEffect(() => {
    const abandon = () => {
      const current = active.current;
      active.current = null;
      startAbort.current?.abort();
      reader.current?.abort();
      if (current !== null) abandonProviderLogin(current);
    };
    const hide = () => {
      abandon();
      setClaim(null);
      setAttempt(undefined);
      setWatching(false);
      setStarting(false);
    };
    window.addEventListener('pagehide', hide);
    return () => {
      window.removeEventListener('pagehide', hide);
      abandon();
    };
  }, []);

  useEffect(() => {
    if (claim === null || !watching) return;
    const controller = new AbortController();
    reader.current = controller;
    let timer: ReturnType<typeof setTimeout>;
    let expiry: ReturnType<typeof setTimeout>;
    const valid = () => !controller.signal.aborted && active.current === claim;
    const read = async (): Promise<void> => {
      if (!valid()) return;
      setReadingAttempt(true);
      try {
        const answer = await readLoginStatus(claim, controller.signal);
        if (!valid()) return;
        clearTimeout(expiry);
        const live = answer.state === 'waiting' && answer.expiresAt !== undefined && answer.expiresAt > Date.now();
        const { userCode, verificationUrl, ...receipt } = answer;
        setAttempt(live && userCode !== undefined && verificationUrl !== undefined ? { ...receipt, userCode, verificationUrl } : receipt);
        if (live) {
          expiry = setTimeout(() => {
            if (!valid()) return;
            // Even a held poll must not leave the old prompt on the card.
            setAttempt(undefined);
            setReadFailedAttempt(true);
            setWatching(false);
            controller.abort();
            setReadingAttempt(false);
          }, answer.expiresAt! - Date.now());
        }
        setStartLost(false);
        setReadFailedAttempt(answer.state === 'unknown' || (answer.state === 'waiting' && !live && answer.expiresAt !== undefined));
        if (shouldPollLogin(answer.state)) timer = setTimeout(() => void read(), 2_000);
        else {
          setWatching(false);
          if (answer.state !== 'unknown') {
            active.current = null;
            setClaim(null);
          }
        }
      } catch {
        if (!valid()) return;
        setAttempt(undefined);
        setReadFailedAttempt(true);
        setWatching(false);
      } finally {
        if (!controller.signal.aborted) setReadingAttempt(false);
      }
    };
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
      if (reader.current === controller) reader.current = null;
    };
  }, [claim, watching]);

  const connect = async (): Promise<void> => {
    if (active.current !== null || startAbort.current !== null || cancelling.current) return;
    setRefusal(null);
    setAttempt(undefined);
    setCancelFailed(false);
    setStartLost(false);
    setReadFailedAttempt(false);
    setStarting(true);
    reconciled.current = false;
    const controller = new AbortController();
    startAbort.current = controller;
    const { signal } = controller;
    try {
      let account = accounts.data?.accounts.find((entry) => entry.backend === SELECTED_PROVIDER);
      if (account === undefined) {
        try {
          account = (await create.mutateAsync({ backend: SELECTED_PROVIDER, name: 'RobotYard', signal })).account;
        } catch (error) {
          if (signal.aborted) { void accounts.refetch(); return; }
          if (error instanceof ApiError && error.code === 'backend_account_conflict') {
            void accounts.refetch();
            setRefusal('An account of this provider already exists: click Connect again to sign it in.');
          } else setRefusal('The provider account could not be created.');
          return;
        } finally {
          create.reset();
        }
      }
      if (signal.aborted) return;
      // The daemon names the attempt, with its own clock (R1). Nothing has
      // started yet, so a refusal here is a definitive one.
      let attemptId: string;
      try {
        attemptId = await issue.mutateAsync({ accountId: account.id, signal });
      } catch {
        if (signal.aborted) return;
        setRefusal('The sign-in could not be started.');
        return;
      } finally {
        issue.reset();
      }
      if (signal.aborted) return;
      const current = { accountId: account.id, attemptId };
      active.current = current;
      setClaim(current);
      try {
        const answer = await start.mutateAsync({ ...current, signal });
        if (signal.aborted || active.current !== current) return;
        setAttempt(answer);
        if (shouldPollLogin(answer.state) || answer.state === 'unknown') setWatching(true);
        else {
          active.current = null;
          setClaim(null);
        }
      } catch {
        if (signal.aborted || active.current !== current) return;
        setStartLost(true);
        setWatching(true);
      } finally {
        start.reset();
      }
    } finally {
      if (startAbort.current === controller) {
        startAbort.current = null;
        setStarting(false);
        setRefusal((current) => (current === START_EXIT_COPY ? null : current));
      }
    }
  };

  const recheckAttempt = (): void => {
    if (watching || cancelling.current) return;
    setWatching(true);
  };

  const cancelAttempt = async (): Promise<boolean> => {
    if (cancelling.current) return false;
    const current = active.current;
    if (current === null) return startAbort.current === null;
    cancelling.current = true;
    reader.current?.abort();
    startAbort.current?.abort();
    setWatching(false);
    setReadingAttempt(false);
    setAttempt(undefined);
    setReadFailedAttempt(false);
    try {
      const outcome = await cancel.mutateAsync(current);
      if (active.current !== current) return false;
      if (outcome === 'unknown' || outcome === 'stopping') {
        setCancelFailed(true);
        return false;
      }
      active.current = null;
      setClaim(null);
      setStartLost(false);
      setCancelFailed(false);
      setAttempt({ attemptId: current.attemptId, state: outcome === 'connected' ? 'connected' : 'cancelled' });
      return true;
    } catch {
      if (active.current === current) setCancelFailed(true);
      return false;
    } finally {
      cancelling.current = false;
      cancel.reset();
    }
  };

  const cancelStart = (): void => {
    if (active.current !== null) { void cancelAttempt(); return; }
    startAbort.current?.abort();
  };

  /** Every departure waits on the same guard, including a router Back. */
  const stopAttempt = async (): Promise<boolean> => {
    if (startAbort.current !== null) {
      setRefusal(START_EXIT_COPY);
      return false;
    }
    return cancelAttempt();
  };

  useBlocker({
    shouldBlockFn: async () => !(await stopAttempt()),
    enableBeforeUnload: false,
  });

  const leave = async (): Promise<void> => {
    switch (providerExit({ starting: startingNow, attemptOpen, view })) {
      case 'block':
        setRefusal(START_EXIT_COPY);
        return;
      case 'cancel':
        if (!(await cancelAttempt())) return;
        if (view === 'fork') {
          onLeave();
          return;
        }
        setView('fork');
        setRefusal(null);
        setCheckFailure(null);
        setCancelFailed(false);
        return;
      case 'fork':
        setView('fork');
        setRefusal(null);
        setCheckFailure(null);
        setCancelFailed(false);
        return;
      default:
        onLeave();
    }
  };
  // The page's one Back control runs this exact handler, so the shell and the
  // branch cannot diverge: no exit skips the cancellation.
  useEffect(() => {
    exitRef.current = leave;
  });

  const runCheck = async (): Promise<void> => {
    if (check.isPending) return;
    setCheckFailure(null);
    try {
      await check.mutateAsync();
      // The host answered; the account and the catalogue are read again so Ready
      // is fresh evidence of all three, not the pre-Check answers (criterion 30).
      setRefreshing(true);
      try {
        await Promise.all([accounts.refetch(), catalog.refetch(), inventory.refetch()]);
      } finally {
        setRefreshing(false);
      }
    } catch (error) {
      // A Check that failed proves nothing: the card says so and keeps Anyway.
      setCheckFailure(error instanceof ApiError ? error.message : 'The local check did not finish.');
    } finally {
      check.reset();
    }
  };

  /** Anyway is an explicit explore intent, not a claim: it cancels a live attempt first. */
  const explore = async (): Promise<void> => {
    if (!(await stopAttempt())) return;
    onExplore();
  };

  /**
   * Continue is a departure like any other: a live attempt (or one whose start
   * answer was lost) is cancelled before the step is left, and a refused
   * cancellation keeps the owner here instead of abandoning it (criterion 30).
   */
  const continueReady = async (): Promise<void> => {
    if (model === null) return;
    if (!(await stopAttempt())) return;
    onReady(model);
  };

  /** The card's one status line: the first fact that holds, in this order. */
  const planLine = (): string => {
    if (reading) return 'Checking the provider again: the card shows ready only after a fresh answer.';
    if (status === 'ready' && model !== null) return `Ready with ${model}.`;
    if (status === 'unavailable') {
      return checkFailure !== null
        ? 'The check did not finish, so nothing here is verified. Check again, or continue anyway to set up your profile.'
        : 'The provider state could not be read. Check again, or continue anyway to set up your profile.';
    }
    // A start still out is this attempt, whatever an earlier one answered: the
    // line never says "cancelled" beside the band that is starting a new one.
    if (phase === 'starting') return 'Starting the provider sign-in…';
    if (phase === 'unconfirmed') return 'The sign-in could not be confirmed.';
    if (phase === 'confirming') return 'Checking the sign-in with the provider…';
    if (attempt?.state === 'waiting') return 'Waiting for the provider to confirm the sign-in…';
    if (attempt?.state === 'starting') return 'Starting the provider sign-in…';
    if (readiness.kind === 'no-model') return 'The account is connected, but it lists no model RobotYard can launch.';
    if (readiness.kind === 'no-installation') {
      return `The ${SELECTED_PROVIDER} tool was not found on this machine. Check below; this build installs no provider.`;
    }
    if (attempt?.state === 'failed') return `The sign-in did not finish (${attempt.reason ?? 'failed'}). Try again.`;
    if (attempt?.state === 'cancelled') {
      return startLost ? 'The sign-in did not start. Nothing was kept. Try again.' : 'The sign-in was cancelled. Nothing was kept.';
    }
    return 'Not signed in. Connect your account to continue.';
  };

  if (view === 'fork') {
    return (
      <section className="ry-column" data-onboarding-step="provider" data-provider-view="fork">
        <ProviderHeader subtitle="RobotYard runs on the AI subscription you already have. Never a bill per token. Only the provider you choose here receives any traffic." />
        <div className="ry-card-list" role="group" aria-label="Choose your LLM">
          <button type="button" className="ry-choice" data-choice="plan" onClick={() => setView('plan')}>
            <span>
              <span className="ry-choice-title">Use my AI subscription</span>
              <span className="ry-choice-detail">The AI tool you already pay for, signed in through RobotYard.</span>
            </span>
            <span className="ry-choice-mark" aria-hidden>
              &rarr;
            </span>
          </button>
          <button type="button" className="ry-choice" data-choice="local" onClick={() => setView('local')}>
            <span>
              <span className="ry-choice-title">Use local models</span>
              <span className="ry-choice-detail">Ollama, no subscription. Not available in this version.</span>
            </span>
            <span className="ry-choice-mark" aria-hidden>
              &rarr;
            </span>
          </button>
        </div>
        <p className="ry-note">Only the selected provider receives traffic: no usage statistics, no lead, no update probe.</p>
        <LegalLabels />
      </section>
    );
  }

  if (view === 'local') {
    return (
      <section className="ry-column" data-onboarding-step="provider" data-provider-view="local">
        <ProviderHeader subtitle="Ollama runs open models on this computer, and nothing leaves your machine. This build cannot launch local models yet." />
        <div className="ry-card-list ry-card-list-flat">
          <div className="ry-choice" data-choice="local-explained">
            <span>
              <span className="ry-choice-title">Ollama</span>
              <span className="ry-choice-detail">
                It runs models locally and nothing leaves your machine. This build cannot launch local models yet, so
                there is nothing to download or install here.
              </span>
            </span>
            <span className="ry-choice-mark">Unavailable</span>
          </div>
        </div>
        <div className="ry-actions">
          <button type="button" className="ry-button-quiet" data-provider-anyway onClick={() => void explore()}>
            Continue anyway
          </button>
        </div>
        <p className="ry-note">Your profile is next. The configured main agent needs a usable provider before it can start.</p>
        <LegalLabels />
      </section>
    );
  }

  return (
    <section className="ry-column ry-provider-panel" data-onboarding-step="provider" data-provider-view="plan">
      <ProviderHeader subtitle={`${SELECTED_PROVIDER}, under a RobotYard-owned account. The provider's sign-in and inference are the only network traffic of this setup.`} />
      <h2 className="ry-provider-branch">Use my AI subscription.</h2>
      {/* The reference's own hint line, in the source's place between the heading
          and the rows: the card's height belongs to the rows, not to its chrome
          (criterion 29). */}
      <p className="ry-hint ry-provider-hint">
        Only {SELECTED_PROVIDER} is offered by this build. Checking reads the local tool only: no vendor is contacted.
      </p>
      <ProviderCliCards inventory={inventory.data} checking={checking} onCheck={() => void runCheck()} checkFailure={checkFailure} />
      {/* The reference's status line under the card, not a second card: the
          panel keeps its rows and the state stays one readable line. */}
      <div className="ry-plan-state" data-plan-card data-plan-state={status}>
        <span className="ry-plan-state-title">{SELECTED_PROVIDER} subscription</span>
        <span role="status" aria-live="polite">
          {planLine()}
        </span>
      </div>

      {band !== null && (
        <div
          className="ry-banner"
          role={band === 'cancel-refused' || band === 'unconfirmed' ? 'alert' : 'status'}
          aria-live="polite"
          data-provider-login={cancelFailed ? 'cancel-refused' : phase === 'live' ? attempt?.state : phase === 'starting' ? 'start-sent' : phase}
        >
          {band === 'waiting' ? (
            <p style={{ margin: 0 }}>
              {SIGN_IN_BAND_COPY.waiting}
              {controls.hint && attempt?.verificationUrl !== undefined && (attempt.expiresAt ?? 0) > Date.now() && (
                <>
                  {' — '}
                  <a href={attempt.verificationUrl} target="_blank" rel="noreferrer noopener">
                    open the provider page
                  </a>
                </>
              )}
              {controls.hint && attempt?.userCode !== undefined && (attempt.expiresAt ?? 0) > Date.now() && (
                <>
                  {' '}and enter the code it shows: <strong data-provider-code>{attempt.userCode}</strong>
                </>
              )}
              .
            </p>
          ) : (
            // A refused cancellation does not reuse the hints as a claim; an
            // unconfirmed attempt says exactly that it could not be confirmed;
            // a start still out says so, beside the Cancel that abandons it.
            <p style={{ margin: 0 }}>{SIGN_IN_BAND_COPY[band]}</p>
          )}
          <div className="ry-actions">
            {controls.cancel && (
              <button
                type="button"
                className="ry-button-quiet"
                data-provider-cancel
                onClick={() => {
                  if (phase === 'starting') cancelStart();
                  else void cancelAttempt();
                }}
                disabled={cancel.isPending}
              >
                {cancelFailed ? 'Cancel again' : 'Cancel'}
              </button>
            )}
            {controls.recheck && (
              <button
                type="button"
                className="ry-button-quiet"
                data-provider-recheck
                onClick={recheckAttempt}
                disabled={readingAttempt || cancel.isPending}
              >
                {readingAttempt ? 'Checking…' : 'Check again'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* The reference's block ends with its action: the disclosure sits above
          the control it qualifies, so the bounded panel keeps the action at the
          bottom of the stage at both widths (criterion 29). */}
      <p className="ry-note">
        By continuing, you accept the provider&apos;s own terms. RobotYard keeps no provider key in this browser and
        sends no usage statistics.
      </p>
      <LegalLabels />

      <p role="status" aria-live="polite" className="ry-status" data-provider-status>
        {refusal ?? ''}
      </p>

      <div className="ry-actions">
        {status === 'ready' && model !== null ? (
          <button type="button" className="ry-button" data-continue onClick={() => void continueReady()}>
            Continue
          </button>
        ) : (
          <button
            type="button"
            className="ry-button"
            data-provider-connect
            onClick={() => void connect()}
            disabled={
              start.isPending || create.isPending || issue.isPending || cancel.isPending || reading || attemptOpen
              || readiness.kind === 'no-installation'
            }
          >
            {start.isPending || create.isPending || issue.isPending
              ? 'Connecting…'
              : refusal !== null
                ? 'Try again'
                : readiness.kind === 'no-account'
                  ? 'Connect the provider'
                  : 'Sign in again'}
          </button>
        )}
        {status !== 'ready' && answered && (
          <button type="button" className="ry-button-quiet" data-provider-anyway onClick={() => void explore()}>
            Continue anyway
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * The fork's two legal labels, in the source's order and without a link: this
 * build opens no vendor or Timon legal page, so they are labelled elements, not
 * promises to a dead URL.
 */
function LegalLabels(): ReactElement {
  return (
    <p className="ry-note" data-legal-labels>
      By continuing, you accept the <span className="ry-legal-label">Terms of use</span> and acknowledge the{' '}
      <span className="ry-legal-label">Privacy policy</span>.
    </p>
  );
}
