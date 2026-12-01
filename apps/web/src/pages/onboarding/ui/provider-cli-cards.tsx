/**
 * The provider inventory, as the subscription card shows it (the source's
 * `provider-cli-cards.tsx`, built-in branch only): one row per CLI the daemon
 * declares, its real installed/ready state, and one Check control for the
 * selected lane. No installer, no update probe, no provider menu and no host
 * sign-in dialog travel with it.
 *
 * A row outside the approved lane stays visible and is marked unavailable: this
 * build starts none of its programs, so offering a button would be a promise it
 * cannot keep.
 */
import type { ReactElement } from 'react';

import { isSelectedProvider, type ProviderCliCard, type ProviderCliInventory } from '@robotyard/contracts';

export function ProviderCliCards({
  inventory,
  checking,
  onCheck,
  checkFailure = null,
}: {
  inventory: ProviderCliInventory | undefined;
  checking: boolean;
  onCheck: () => void;
  /** A Check the daemon refused or the relay dropped: said here, never swallowed. */
  checkFailure?: string | null;
}): ReactElement {
  const rows: ProviderCliCard[] = inventory?.backends ?? [];
  return (
    <section className="ry-cli-cards" aria-label="Provider tools" data-provider-clis>
      <div className="ry-cli-head">
        <span className="ry-choice-title">The tools on this machine</span>
        <button type="button" className="ry-button-quiet" data-provider-check onClick={onCheck} disabled={checking}>
          {checking ? 'Checking…' : 'Check'}
        </button>
      </div>
      {checkFailure != null && (
        <p className="ry-choice-detail" role="alert" data-provider-check-error>
          {checkFailure}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="ry-choice-detail">No provider tool was found yet.</p>
      ) : (
        // The reference's one scrollable pane: the card keeps its head and its
        // hint, and only the rows scroll when the panel is bounded (criterion 29).
        <div className="ry-cli-rows" data-provider-cli-rows>
          {rows.map((row) => {
            const lane = isSelectedProvider(row.provider);
            const state = !row.installed ? 'missing' : row.ready ? 'ready' : 'signed-out';
            const name = row.label || row.name || row.provider;
            return (
              <div key={row.provider} className="ry-cli-row" data-cli={row.provider} data-lane={lane ? 'selected' : 'other'}>
                {/* The source's row mark, drawn from the row itself: no vendor logo
                    and no remote asset travels with this card. */}
                <span className="ry-cli-icon" aria-hidden data-cli-icon={row.provider}>
                  {name.slice(0, 1).toUpperCase()}
                </span>
                <span className="ry-cli-text">
                  <span className="ry-choice-title">{name}</span>
                  <span className="ry-cli-state" data-cli-state={state}>
                    {!row.installed
                      ? 'Not installed'
                      : lane
                        ? row.ready
                          ? 'Installed · RobotYard account signed in'
                          : 'Installed · account not signed in'
                        : 'Installed · not available in this version'}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
