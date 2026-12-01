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
 *
 * The card sits in the bounded V6 panel, and its rows pane shows WHOLE rows only
 * (criterion 29). The slot around the card is the room the panel leaves after
 * the header, the status line, a pending sign-in, the disclosures and the
 * action; the pane is sized to the rows that fit in it, never to a cut row, and
 * the slot's floor is the card's head plus its first row, so a pending attempt or
 * a refusal can narrow the inventory to one row but never take it off screen.
 */
import { useLayoutEffect, useRef, type ReactElement } from 'react';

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
  const { slot, card, pane } = useWholeRows(`${rows.map((row) => `${row.provider}:${row.installed}:${row.ready}`).join(',')}|${checkFailure ?? ''}`);
  return (
    <div className="ry-cli-slot" ref={slot} data-provider-cli-slot>
      <section className="ry-cli-cards" aria-label="Provider tools" data-provider-clis ref={card}>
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
          <div className="ry-cli-rows" data-provider-cli-rows ref={pane}>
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
    </div>
  );
}

/**
 * Fit the rows pane to whole rows. Measured, not guessed: a row's height depends
 * on the width and on its state copy, so the fit reads the rows themselves and
 * runs again whenever the room changes (a banner, a refusal, a resize) or the
 * rows do (`content`). The fit is scheduled outside the observer's own delivery,
 * so changing the pane never re-enters it.
 */
function useWholeRows(content: string) {
  const slot = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const room = slot.current;
    const box = card.current;
    if (room === null || box === null) return undefined;
    const fit = (): void => {
      const list = pane.current;
      if (list === null) {
        room.style.minHeight = '';
        return;
      }
      const heights = Array.from(list.children, (row) => row.getBoundingClientRect().height);
      // The card's own chrome: its head, a Check refusal, its borders.
      const chrome = box.getBoundingClientRect().height - list.getBoundingClientRect().height;
      const first = heights[0] ?? 0;
      const floor = `${Math.ceil(chrome + first)}px`;
      if (room.style.minHeight !== floor) room.style.minHeight = floor;
      const space = room.getBoundingClientRect().height - chrome;
      let shown = 0;
      for (const height of heights) {
        if (shown + height > space + 0.5) break;
        shown += height;
      }
      const cap = `${Math.max(shown, first)}px`;
      if (list.style.maxHeight !== cap) list.style.maxHeight = cap;
    };
    fit();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    // The room, and every row: a row's height moves on its own when the web font
    // swaps in or a scrollbar narrows the pane, and a stale cap would cut it.
    observer.observe(room);
    if (pane.current !== null) for (const row of Array.from(pane.current.children)) observer.observe(row);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [content]);
  return { slot, card, pane };
}
