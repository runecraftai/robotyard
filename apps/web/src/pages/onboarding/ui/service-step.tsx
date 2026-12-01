/**
 * "When you log out, should RobotYard keep working?" (the source's
 * `steps/background.tsx`). Nothing is preselected: the answer is the owner's
 * click. The day-one lane is the logged-in option — a `systemd --user` unit in
 * `session` mode, leaving `Linger=` untouched; the logged-out option stays
 * visible, disabled, with its real explanation, and never installs.
 *
 * A successful HTTP answer is not readiness. After the install the page re-reads
 * the machine's own status and advances only when the unit is registered and the
 * machine confirmed it stops with the session; a lingering unit (a failed
 * `disable-linger`), an unreadable answer or another installation's unit is the
 * preparation card with its own line and a retry.
 *
 * Nothing is preselected: the remembered mode file is not a selection, because a
 * recorded choice that the machine did not honour reads exactly like a live one.
 */
import { useState, type ReactElement } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';

import type { ServiceStatus } from '@robotyard/contracts';

import { installServiceMutation, serviceStatusQuery } from '../index.ts';
import { lingerWarning, preparationFailure, preparationHelp, servicePhase, type PreparationFailure } from '../service-preparation.ts';
import { PreparationCard } from './preparation-card.tsx';

export function ServiceStep({ status, onDone }: { status: ServiceStatus | undefined; onDone: (status: ServiceStatus | undefined) => void }): ReactElement {
  const read = useQuery(serviceStatusQuery());
  const install = useMutation(installServiceMutation());
  const [failure, setFailure] = useState<PreparationFailure | null>(null);
  const current = read.data ?? status;
  const phase = servicePhase(current, read.isPending);
  // The linger bit alone decides the warning, exactly as the source does: a
  // lingering account is warned before the choice even when the unit is not
  // registered yet, because answering "Only while I'm logged in" turns lingering
  // off for the whole user manager (criterion 25).
  const lingering = lingerWarning(current);

  const chooseSession = async (): Promise<void> => {
    setFailure(null);
    try {
      await install.mutateAsync();
    } catch {
      // The re-read below is the proof, not the refusal: a transport failure may
      // still have registered the unit, and a 200 may not have.
    }
    const fresh = await read.refetch();
    const problem = preparationFailure(fresh.data);
    setFailure(problem);
    if (problem === null) onDone(fresh.data);
  };

  if (phase === 'unsupported') {
    return (
      <section className="ry-column" data-onboarding-step="background" aria-busy={read.isPending}>
        <h1 className="ry-title">When you log out, should RobotYard keep working?</h1>
        <p className="ry-subtitle">RobotYard runs as a background service on this computer.</p>
        <PreparationCard failure="unsupported" retrying={read.isFetching} onRetry={() => void read.refetch()} />
      </section>
    );
  }

  // Already answered, and the machine confirmed it: this is the step the
  // provider's Back reopens, so it says what is in place instead of asking again.
  if (phase === 'prepared') {
    return (
      <section className="ry-column" data-onboarding-step="background" data-service-phase="prepared" aria-busy={read.isPending}>
        <h1 className="ry-title">When you log out, should RobotYard keep working?</h1>
        <p className="ry-subtitle">
          The service is registered and stops when you log out, as you chose. Nothing to do here.
        </p>
        <div className="ry-actions">
          <button type="button" className="ry-button" data-service-reviewed onClick={() => onDone(current)}>
            Continue
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="ry-column" data-onboarding-step="background" aria-busy={install.isPending}>
      <h1 className="ry-title">When you log out, should RobotYard keep working?</h1>
      <p className="ry-subtitle">
        RobotYard runs as a background service on this computer. Choose whether it stops with your session or keeps
        going.
      </p>
      <div className="ry-card-list" role="group" aria-label="Service session mode">
        <button
          type="button"
          className="ry-choice"
          data-session-mode="session"
          disabled={install.isPending || read.isFetching}
          onClick={() => void chooseSession()}
        >
          <span className="ry-choice-icon" aria-hidden>
            <SunIcon />
          </span>
          <span>
            <span className="ry-choice-title">
              Only while I&apos;m logged in <span className="ry-choice-badge">Recommended</span>
            </span>
            <span className="ry-choice-detail">
              RobotYard stops when you log out and starts again when you log back in. Locking the screen keeps it
              running.
            </span>
            {lingering && (
              <span className="ry-choice-note" data-linger-note>
                Lingering is already on for your account: this choice turns it off, so your other user services also
                stop when you log out.
              </span>
            )}
          </span>
          <span className="ry-choice-mark" aria-hidden>
            &rarr;
          </span>
        </button>
        <button type="button" className="ry-choice" data-session-mode="always" disabled>
          <span className="ry-choice-icon" aria-hidden>
            <MoonIcon />
          </span>
          <span>
            <span className="ry-choice-title">Even when I&apos;m logged out</span>
            <span className="ry-choice-detail">
              Routines, night tasks and webhooks keep running with nobody at the screen, as long as the computer is
              on. Not available in this version.
            </span>
          </span>
          <span className="ry-choice-mark">Unavailable</span>
        </button>
      </div>
      {failure !== null && <PreparationCard failure={failure} retrying={read.isFetching} onRetry={() => void chooseSession()} />}
      <p role="status" aria-live="polite" className="ry-status" data-service-status>
        {install.isPending ? 'Registering the service…' : failure === null ? '' : preparationHelp(failure)}
      </p>
      <p className="ry-note">You can change this later with robot service session-mode on this machine.</p>
    </section>
  );
}

function SunIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z" />
    </svg>
  );
}
