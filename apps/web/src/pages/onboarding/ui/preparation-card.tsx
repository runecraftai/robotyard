/**
 * The blocked preparation card: what the machine said, in fixed local words,
 * with one retry. It replaces the old "pending forever" line and never offers a
 * portable bypass into the agent.
 */
import type { ReactElement } from 'react';

import { preparationHelp, type PreparationFailure } from '../service-preparation.ts';

export function PreparationCard({
  failure,
  onRetry,
  retrying = false,
}: {
  failure: PreparationFailure;
  onRetry: () => void;
  retrying?: boolean;
}): ReactElement {
  return (
    <section className="ry-preparation" data-preparation={failure} role="group" aria-label="Service preparation">
      <div className="ry-preparation-head">
        <span aria-hidden className="ry-preparation-icon">
          !
        </span>
        <span>
          <span className="ry-choice-title">
            {failure === 'unsupported' ? 'The background service is not available here' : 'The service is not ready yet'}
          </span>
          <span className="ry-choice-detail">{preparationHelp(failure)}</span>
        </span>
      </div>
      <button type="button" className="ry-button-quiet" onClick={onRetry} disabled={retrying}>
        {retrying ? 'Checking again…' : 'Try again'}
      </button>
    </section>
  );
}
