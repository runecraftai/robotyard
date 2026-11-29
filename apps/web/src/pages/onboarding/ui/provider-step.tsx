import { useEffect, useRef, useState } from 'react';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { SELECTED_PROVIDER, isSelectedProvider } from '@robotyard/contracts';

import { ApiError } from '../../../shared/api/index.ts';
import {
  cancelProviderLoginMutation,
  createProviderAccountMutation,
  providerAccountKeys,
  providerAccountsQuery,
  providerCatalogKeys,
  providerCatalogQuery,
  providerLoginQuery,
  startProviderLoginMutation,
  submitProviderLoginCodeMutation,
} from '../index.ts';

export type ProviderReadiness =
  | { kind: 'no-account' }
  | { kind: 'not-connected'; accountId: string }
  | { kind: 'no-model'; accountId: string }
  | { kind: 'ready'; accountId: string; model: string };

/**
 * Whether the selected provider can actually run: an account RobotYard holds for
 * the one approved lane, signed in through RobotYard, and at least one model this
 * daemon lists for THAT account instance. A binary on the machine, an ambient CLI
 * sign-in or another provider's catalogue entry proves nothing and is never consulted.
 */
export function providerReadiness(input: {
  accounts: { id: string; instanceId: string; backend: string; ready: boolean }[];
  catalog: { id: string; defaultModel: string | null; models: { id: string }[] }[];
}): ProviderReadiness {
  const account = input.accounts.find((entry) => isSelectedProvider(entry.backend));
  if (account === undefined) return { kind: 'no-account' };
  if (!account.ready) return { kind: 'not-connected', accountId: account.id };
  // The catalogue lists the account's instance, never the bare backend: the sheet
  // and this check read the same entry, so the saved seat is the signed-in one.
  const backend = input.catalog.find(
    (entry) => entry.id === account.instanceId && entry.models.length > 0,
  );
  if (backend === undefined) return { kind: 'no-model', accountId: account.id };
  return {
    kind: 'ready',
    accountId: account.id,
    model: backend.defaultModel ?? backend.models[0]?.id ?? '',
  };
}

/**
 * "Choose your LLM" (Timon's `steps/llm.tsx`), narrowed to day one: the one
 * RobotYard-scoped subscription account. The card shows the provider's own
 * sign-in — the browser receives interactive hints only, never a credential —
 * and the ready line appears only once `providerReadiness` says a listed model
 * can run.
 */
export function ProviderStep({ onReady }: { onReady: (model: string) => void }) {
  const accounts = useQuery(providerAccountsQuery());
  const catalog = useQuery(providerCatalogQuery());
  const create = useMutation(createProviderAccountMutation());
  const start = useMutation(startProviderLoginMutation());
  const cancel = useMutation(cancelProviderLoginMutation());
  const submitCode = useMutation(submitProviderLoginCodeMutation());
  const [accountId, setAccountId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const login = useQuery(providerLoginQuery(accountId, 2_000));
  const queryClient = useQueryClient();
  // The sign-in turned `connected`: the accounts and the catalogue are now stale
  // and nothing else refetches them (`refetchOnWindowFocus` is off), so the card
  // kept saying "Sign in again" until a reload (criterion 6). One invalidation
  // per transition, after the poll has stopped (`providerLoginQuery`).
  const reconciled = useRef(false);
  useEffect(() => {
    if (login.data?.login?.state !== 'connected') return;
    if (reconciled.current) return;
    reconciled.current = true;
    void queryClient.invalidateQueries({ queryKey: providerAccountKeys.root });
    void queryClient.invalidateQueries({ queryKey: providerCatalogKeys.root });
  }, [login.data, queryClient]);
  const readiness = providerReadiness({
    accounts: accounts.data?.accounts ?? [],
    catalog: catalog.data?.backends ?? [],
  });
  // The one approved lane (day one: Codex, under a RobotYard-owned account).
  // Never `backends[0]`: a second provider's card is not a choice this slice offers.
  const backend = accounts.data?.backends.find((entry) => isSelectedProvider(entry)) ?? SELECTED_PROVIDER;
  const attempt = login.data?.login;
  const refusal =
    start.error instanceof ApiError
      ? start.error.message
      : create.error instanceof ApiError
        ? create.error.message
        : submitCode.error instanceof ApiError
          ? submitCode.error.message
          : null;

  const connect = async () => {
    const existing = accounts.data?.accounts.find((entry) => entry.backend === backend);
    const account =
      existing ??
      (await create.mutateAsync({ backend, name: 'RobotYard' }).catch(() => null))?.account ??
      null;
    if (account === null) return;
    setAccountId(account.id);
    const started = await start.mutateAsync(account.id).catch(() => null);
    if (started !== null) setAccountId(account.id);
  };

  return (
    <section className="ry-column" data-onboarding-step="provider">
      <h1 className="ry-title">Choose your LLM.</h1>
      <p className="ry-subtitle">
        RobotYard runs on the AI subscription you already have. Never a bill per token. Only the provider you
        choose here receives any traffic.
      </p>
      <div className="ry-card-list">
        <div className="ry-choice" data-choice="plan">
          <span>
            <span className="ry-choice-title">Use my AI subscription</span>
            <span className="ry-choice-detail">
              {readiness.kind === 'ready'
                ? `Ready with ${readiness.model}.`
                : readiness.kind === 'no-model'
                  ? 'The account is connected, but it lists no model RobotYard can launch.'
                  : `${backend}, under a RobotYard-owned account.`}
            </span>
          </span>
          <span className="ry-choice-mark">{backend}</span>
        </div>
        <div className="ry-choice" data-choice="local" aria-disabled="true">
          <span>
            <span className="ry-choice-title">Use local models</span>
            <span className="ry-choice-detail">
              Ollama, no subscription. Not available in this version.
            </span>
          </span>
          <span className="ry-choice-mark">Unavailable</span>
        </div>
      </div>

      <div className="ry-actions">
        {readiness.kind !== 'ready' && (
          <button
            type="button"
            className="ry-button"
            onClick={() => void connect()}
            disabled={start.isPending || create.isPending}
          >
            {readiness.kind === 'no-account' ? 'Connect the provider' : 'Sign in again'}
          </button>
        )}
        {readiness.kind === 'ready' && (
          <button type="button" className="ry-button" data-continue onClick={() => onReady(readiness.model)}>
            Continue
          </button>
        )}
      </div>

      {attempt !== undefined && attempt.state !== 'connected' && attempt.state !== 'cancelled' && (
        <div className="ry-banner" role="status" aria-live="polite" data-provider-login={attempt.state}>
          <p style={{ margin: 0 }}>
            Waiting for the provider&apos;s own sign-in
            {attempt.verificationUrl !== undefined && (
              <>
                {' — '}
                <a href={attempt.verificationUrl} target="_blank" rel="noreferrer noopener">
                  open the provider page
                </a>
              </>
            )}
            {attempt.userCode !== undefined && <> and enter the code it shows: <strong>{attempt.userCode}</strong></>}.
          </p>
          {attempt.reason !== undefined && <p style={{ margin: '6px 0 0' }}>{attempt.reason}</p>}
          <form
            className="ry-actions"
            onSubmit={(event) => {
              event.preventDefault();
              if (accountId === null || code.trim() === '') return;
              void submitCode.mutateAsync({ accountId, code: code.trim() });
            }}
          >
            <input
              aria-label="Sign-in code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="one-time-code"
              style={{ width: 200 }}
            />
            <button type="submit" className="ry-button-quiet" disabled={submitCode.isPending}>
              Finish sign-in
            </button>
            <button
              type="button"
              className="ry-link-button"
              disabled={cancel.isPending}
              onClick={() => {
                if (accountId !== null) void cancel.mutateAsync(accountId);
              }}
            >
              Cancel
            </button>
          </form>
        </div>
      )}

      <p role="status" aria-live="polite" className="ry-status" data-provider-status>
        {refusal ?? ''}
      </p>
      <p className="ry-note">
        By continuing, you accept the provider&apos;s own terms. RobotYard sends no usage statistics and no lead;
        the selected provider&apos;s sign-in and inference are the only network traffic of this setup.
      </p>
    </section>
  );
}
