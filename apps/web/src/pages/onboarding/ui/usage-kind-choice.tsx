/**
 * Who the account uses RobotYard for (the source's `usage-kind-choice.tsx`):
 * optional, three rows, written on selection. The agency answer shows the
 * source's explanation area and nothing that could send a lead — no checkbox,
 * no address field, no submit, no queue. The choice stays on this machine.
 */
import type { ReactElement } from 'react';

import { USAGE_KINDS, type UsageKind } from '../onboarding-profile.ts';

const COPY: Readonly<Record<UsageKind, { title: string; description: string; icon: ReactElement }>> = {
  solo: {
    title: 'For me',
    description: 'My own projects and daily work.',
    icon: <UserIcon />,
  },
  team: {
    title: 'For my team or company',
    description: 'Several people, shared agents and projects.',
    icon: <TeamIcon />,
  },
  agency: {
    title: 'For my agency or my clients',
    description: 'I build and run agents for clients.',
    icon: <AgencyIcon />,
  },
};

export function UsageKindChoice({
  value,
  disabled = false,
  onChoose,
}: {
  value: UsageKind | null;
  disabled?: boolean;
  onChoose: (kind: UsageKind) => void;
}): ReactElement {
  return (
    <div className="ry-usage">
      <h2 className="ry-usage-title">Who do you use RobotYard for?</h2>
      <p className="ry-usage-subtitle">Optional</p>
      <div role="group" aria-label="Who do you use RobotYard for?" className="ry-card-list ry-card-list-flat">
        {USAGE_KINDS.map((kind) => {
          const chosen = value === kind;
          return (
            <button
              key={kind}
              type="button"
              className="ry-choice"
              data-usage-kind={kind}
              aria-pressed={chosen}
              disabled={disabled}
              onClick={() => onChoose(kind)}
            >
              <span className="ry-choice-icon" aria-hidden>
                {COPY[kind].icon}
              </span>
              <span>
                <span className="ry-choice-title">
                  {COPY[kind].title}
                  {kind === 'agency' && <span className="ry-choice-badge">Partner program</span>}
                </span>
                <span className="ry-choice-detail">{COPY[kind].description}</span>
              </span>
              <span aria-hidden className={chosen ? 'ry-choice-check ry-choice-check-on' : 'ry-choice-check'}>
                {chosen ? '✓' : ''}
              </span>
            </button>
          );
        })}
      </div>
      {value === 'agency' && (
        <div className="ry-agency-note" data-agency-offer>
          <span className="ry-choice-title">Built for agencies</span>
          <p>
            This choice stays on this machine. RobotYard does not send a lead, does not contact anyone and does not
            use your account address.
          </p>
        </div>
      )}
    </div>
  );
}

function UserIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20a8 8 0 0 1 16 0" />
    </svg>
  );
}

function TeamIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 19a6.5 6.5 0 0 1 13 0" />
      <path d="M16 5.5a3.5 3.5 0 0 1 0 7M18 19a6.5 6.5 0 0 0-2-4.7" />
    </svg>
  );
}

function AgencyIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M3 21V7l7-4v18M10 21h11V11l-6-3" />
      <path d="M6 9h1M6 13h1M6 17h1M14 13h1M14 17h1" />
    </svg>
  );
}
