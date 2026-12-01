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

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RobotHead, type RobotHeadShape } from 'robot-heads';

import { SELECTED_PROVIDER, isSelectedProvider, type ProviderCliInventory } from '@robotyard/contracts';

import { ApiError } from '../../../shared/api/index.ts';
import {
  cancelProviderLoginMutation,
  checkProviderClisMutation,
  createProviderAccountMutation,
  forgetProviderLoginStarts,
  providerAccountsQuery,
  providerCatalogQuery,
  providerClisQuery,
  providerLoginKeys,
  providerLoginQuery,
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
  startProvesNothingStarted,
} from '../llm-choice.ts';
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
  const start = useMutation(startProviderLoginMutation());
  const cancel = useMutation(cancelProviderLoginMutation());
  const check = useMutation(checkProviderClisMutation());
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>('fork');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [checkFailure, setCheckFailure] = useState<string | null>(null);
  const [cancelFailed, setCancelFailed] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // The start request is out: set with the account id in one update, so the
  // status read can never be sent ahead of the start it would contradict.
  const [startSent, setStartSent] = useState(false);
  // The start's answer never arrived: what the card says until a read settles it.
  const [startLost, setStartLost] = useState(false);
  const login = useQuery(providerLoginQuery(accountId, 2_000, startSent));
  const reconciled = useRef(false);
  // The create or the start that has not answered yet: the band's Cancel (and
  // the view going away) aborts it, and the card then cancels on the daemon
  // whatever the start may have begun there (criterion 30).
  const startAbort = useRef<AbortController | null>(null);
  const [startCancelling, setStartCancelling] = useState(false);
  const mounted = useRef(true);

  /** Creating or starting is not observable yet, so it blocks an exit by itself. */
  const startingNow = create.isPending || start.isPending || startSent;
  // A failed read is not the last answer it replaced: the card does not keep a
  // hint (or a "cancelled") it could not confirm.
  const attempt = login.isError ? undefined : login.data?.login;
  const phase = signInPhase({ accountId, starting: startingNow, readFailed: login.isError, state: attempt?.state });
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

  // A private interactive prompt is not resumed by a reload, and nothing of it
  // is left in a cache when the view goes away.
  useEffect(() => () => {
    if (accountId !== null) queryClient.removeQueries({ queryKey: providerLoginKeys.account(accountId) });
  }, [accountId, queryClient]);

  // The view going away abandons a start still out — through the same path as
  // the owner's Cancel, so a late answer is cancelled and forgotten instead of
  // landing in the cache — and keeps no settled start behind.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      startAbort.current?.abort();
      forgetProviderLoginStarts(queryClient);
    };
  }, [queryClient]);

  /**
   * Every terminal path ends here: the attempt's query and every settled start
   * mutation go, so no query and no mutation still holds the provider's hint
   * (criterion 30). `id` is explicit for the paths that run after the render
   * that started them, whose `accountId` is stale.
   */
  const forgetAttempt = (id: string | null = accountId): void => {
    if (id !== null) queryClient.removeQueries({ queryKey: providerLoginKeys.account(id) });
    forgetProviderLoginStarts(queryClient);
    // A settled attempt is not an open one: clearing the id stops a dead claim
    // from blocking the one Back, and keeps the sign-in control honest.
    setAccountId(null);
    setStartLost(false);
    cancel.reset();
  };

  /**
   * The account stays, its answer does not: the poll asks the daemon again
   * instead of reading a terminal answer left by an earlier attempt.
   */
  const reReadAttempt = (id: string): void => {
    queryClient.removeQueries({ queryKey: providerLoginKeys.account(id) });
  };

  const connect = async (): Promise<void> => {
    if (start.isPending || create.isPending || startAbort.current !== null) return;
    setRefusal(null);
    setCancelFailed(false);
    setStartLost(false);
    reconciled.current = false;
    const controller = new AbortController();
    startAbort.current = controller;
    const { signal } = controller;
    try {
      const existing = accounts.data?.accounts.find((entry) => entry.backend === SELECTED_PROVIDER);
      let account = existing ?? null;
      if (account === null) {
        try {
          account = (await create.mutateAsync({ backend: SELECTED_PROVIDER, name: 'RobotYard', signal })).account;
        } catch (error) {
          if (signal.aborted) {
            // Cancelled before any sign-in was asked for: nothing runs on the
            // daemon. The account may exist by now, so the next Connect reads it.
            void accounts.refetch();
            return;
          }
          if (error instanceof ApiError && error.code === 'backend_account_conflict') {
            // One account per owner: refresh, and use the one that exists on the next click.
            await accounts.refetch();
            setRefusal('An account of this provider already exists: click Connect again to sign it in.');
            return;
          }
          setRefusal(error instanceof ApiError ? error.message : 'The provider account could not be created.');
          return;
        } finally {
          create.reset();
        }
        if (signal.aborted) {
          void accounts.refetch();
          return;
        }
      }
      setStartSent(true);
      setAccountId(account.id);
      let answered = false;
      try {
        await start.mutateAsync({ accountId: account.id, signal });
        answered = true;
      } catch (error) {
        // An abandoned start is settled below, by the cancellation itself.
        if (!signal.aborted) {
          // Only the daemon's own refusal proves nothing started, and only it is
          // said as a refusal. An answer that never arrived (or a gateway that could
          // not read the daemon) may have left the provider's program running, so
          // the card keeps the account, says it is confirming, and lets the read —
          // or the Cancel it shows, or the cancellation every exit runs — settle it.
          // "Could not be started" there was a claim the card could not make
          // (criterion 30).
          if (startProvesNothingStarted(error instanceof ApiError ? error.status : null)) {
            setRefusal(error instanceof ApiError ? error.message : 'The sign-in could not be started.');
            forgetAttempt(account.id);
          } else {
            setStartLost(true);
            reReadAttempt(account.id);
          }
        }
      } finally {
        start.reset();
        // The answer, hint included, now lives only in the attempt's query.
        forgetProviderLoginStarts(queryClient);
      }
      if (signal.aborted) {
        // The owner cancelled while the start was out (or the view went away).
        // The daemon starts the provider's program before it answers, so an
        // abandoned request proves nothing: the attempt is cancelled there too,
        // and a refusal keeps the claim on screen with its "Cancel again".
        if (!(await cancelAttempt(account.id)) && !answered) setStartLost(true);
        if (!mounted.current) queryClient.removeQueries({ queryKey: providerLoginKeys.account(account.id) });
      }
      setStartSent(false);
    } finally {
      startAbort.current = null;
      setStartCancelling(false);
      // "The sign-in is starting… cancel it" described the start that just
      // settled: it does not outlive it (a refusal or another line stays).
      setRefusal((current) => (current === START_EXIT_COPY ? null : current));
    }
  };

  /** The band's Cancel while the create or the start has not answered. */
  const cancelStart = (): void => {
    const controller = startAbort.current;
    if (controller === null || controller.signal.aborted) return;
    setStartCancelling(true);
    controller.abort();
  };

  /** The unconfirmed attempt's own re-read: the poll does not retry a failure by itself. */
  const recheckAttempt = (): void => {
    if (login.isFetching) return;
    void login.refetch();
  };

  const cancelAttempt = async (id: string | null = accountId): Promise<boolean> => {
    if (id === null) return true;
    if (cancel.isPending) return false;
    // `cancelFailed` is NOT cleared here: the waiting card still holds the live
    // answer, so clearing it put the ephemeral hint back on screen for the whole
    // length of the retry's DELETE (criterion 30). The refusal copy stays until
    // the daemon answers.
    try {
      await cancel.mutateAsync(id);
      forgetAttempt(id);
      setCancelFailed(false);
      return true;
    } catch (error) {
      // An attempt the daemon no longer holds is already gone; anything else
      // leaves the claim open until Cancel succeeds.
      if (error instanceof ApiError && error.code === 'signin_not_in_progress') {
        forgetAttempt(id);
        return true;
      }
      setCancelFailed(true);
      return false;
    } finally {
      cancel.reset();
    }
  };

  /**
   * Leave the branch only once nothing is pending: a live attempt (or one whose
   * start was sent and not read yet) is cancelled first, and a cancellation the
   * daemon did not confirm keeps the owner here with the refusal instead of a
   * dead claim behind.
   */
  const stopAttempt = async (): Promise<boolean> => {
    if (attemptOpen) return await cancelAttempt();
    forgetAttempt();
    return true;
  };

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
    if (startingNow) {
      setRefusal(START_EXIT_COPY);
      return;
    }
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
              {controls.hint && attempt?.verificationUrl !== undefined && (
                <>
                  {' — '}
                  <a href={attempt.verificationUrl} target="_blank" rel="noreferrer noopener">
                    open the provider page
                  </a>
                </>
              )}
              {controls.hint && attempt?.userCode !== undefined && (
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
                disabled={cancel.isPending || startCancelling}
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
                disabled={login.isFetching || cancel.isPending}
              >
                {login.isFetching ? 'Checking…' : 'Check again'}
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
              start.isPending || create.isPending || cancel.isPending || reading || attemptOpen
              || readiness.kind === 'no-installation'
            }
          >
            {start.isPending || create.isPending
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
