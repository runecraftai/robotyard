import { useState } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';

import { ApiError } from '../../../shared/api/index.ts';
import { SELECTED_PROVIDER, isSelectedProvider } from '@robotyard/contracts';
import {
  mainAgentQuery,
  providerCatalogQuery,
  renameMainAgentMutation,
  saveAgentConfigMutation,
} from '../index.ts';

import type { AgentCreationView } from '../onboarding-profile.ts';

export type AgentStepMode = 'onboarding' | 'recovery';

/**
 * The main seat's sheet (Timon's `steps/agent.tsx` and its sheet view, narrowed
 * to day one): the **existing** seat, renamed and configured — never a new bot.
 * The name is written first and the configuration second, so a failed config
 * leaves the same named seat open for another try, with the daemon's
 * `configured` marker still unset and the welcome still closed (AD-013).
 */
export function AgentStep({
  mode,
  onDone,
  recommendedView = 'sheet',
}: {
  mode: AgentStepMode;
  onDone: () => void;
  /** The view the saved profile recommends. S2 opens the existing Sheet; S3 renders the three. */
  recommendedView?: AgentCreationView;
}) {
  const main = useQuery(mainAgentQuery());
  const catalog = useQuery(providerCatalogQuery());
  const rename = useMutation(renameMainAgentMutation());
  const save = useMutation(saveAgentConfigMutation());
  const [name, setName] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const seat = main.data;
  // Timon's own list; a deterministic first one, so a test and a screenshot agree.
  const suggested = 'Nova';
  const draftName = name ?? (seat?.name !== null && seat?.name !== undefined && seat.name !== '_main' ? seat.name : suggested);
  // The one approved lane only: another provider's catalogue entry is not a
  // model this sheet may save (no second lane, no silent fallback).
  const backends = (catalog.data?.backends ?? []).filter(
    (entry) => isSelectedProvider(entry.id) && entry.models.length > 0,
  );
  const chosen = backends[0];
  const chosenModel = model ?? chosen?.defaultModel ?? chosen?.models[0]?.id ?? null;
  const busy = rename.isPending || save.isPending;
  const saving = busy;
  const refusal = failure ?? (save.error instanceof ApiError ? save.error.message : rename.error instanceof ApiError ? rename.error.message : null);

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    if (draftName.trim() === '') {
      setFailure('Give it a name first.');
      return;
    }
    let canonical = seat?.name ?? null;
    try {
      if (seat?.named !== true || canonical !== draftName.trim()) {
        canonical = (await rename.mutateAsync({ name: draftName.trim() })).name;
      }
    } catch (error) {
      setFailure(error instanceof ApiError ? error.message : 'The name could not be saved.');
      return;
    }
    try {
      await save.mutateAsync({
        name: canonical,
        patch: {
          ...(chosen === undefined ? {} : { backend: chosen.id }),
          ...(chosenModel === null ? {} : { model: chosenModel }),
        },
      });
      onDone();
    } catch {
      // The seat keeps the name it now has; the step reopens on it and the
      // welcome does not open. The gateway owns the browser-facing text, so no
      // internal code is appended here.
      setFailure(`${canonical} is named, but its settings could not be saved. Try again.`);
      void main.refetch();
    }
  };

  if (main.isPending) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Loading your profile…</p>
      </section>
    );
  }

  return (
    <section className="ry-column" data-onboarding-step="agent" data-agent-mode={mode} data-recommended-view={recommendedView}>
      <h1 className="ry-title">Configure your agent</h1>
      <p className="ry-subtitle">
        {mode === 'recovery'
          ? 'This is the same main agent: rename it and pick the model it runs on.'
          : 'Every setting stays editable in its profile later.'}
      </p>
      <form className="ry-form" onSubmit={(event) => void submit(event)} noValidate aria-busy={saving}>
        <div className="ry-field">
          <label className="ry-label" htmlFor="agent-name">
            Its name
          </label>
          <input
            id="agent-name"
            autoFocus
            maxLength={48}
            placeholder="Give it a name"
            value={draftName}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
          />
          <p className="ry-hint">The main agent keeps its orchestrator role: this only names the seat.</p>
        </div>
        <div className="ry-field">
          <label className="ry-label" htmlFor="agent-model">
            Engine
          </label>
          <select
            id="agent-model"
            value={chosenModel ?? ''}
            onChange={(event) => setModel(event.target.value)}
            disabled={busy || chosen === undefined}
          >
            {backends.flatMap((entry) =>
              entry.models.map((entryModel) => (
                <option key={`${entry.id}:${entryModel.id}`} value={entryModel.id}>
                  {entry.label} · {entryModel.label}
                </option>
              )),
            )}
          </select>
          <p className="ry-hint">The model the selected {SELECTED_PROVIDER} account can launch. One provider, no fallback.</p>
        </div>
        <p role="status" aria-live="polite" className="ry-status" data-agent-status>
          {refusal ?? ''}
        </p>
        <button type="submit" className="ry-button" disabled={saving || chosen === undefined}>
          {saving ? `Bringing ${draftName || 'your agent'} to life…` : `Bring ${draftName || 'your agent'} to life`}
        </button>
      </form>
    </section>
  );
}
