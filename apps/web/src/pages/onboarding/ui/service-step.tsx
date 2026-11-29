import { useMutation, useQuery } from '@tanstack/react-query';

import { ApiError } from '../../../shared/api/index.ts';
import { installServiceMutation, serviceStatusQuery, type ServiceStatus } from '../index.ts';

/**
 * "When you log out, should RobotYard keep working?" (Timon's
 * `steps/background.tsx`). Nothing is preselected: the answer is the owner's
 * click. The day-one lane is the logged-in option — a `systemd --user` unit in
 * `session` mode, leaving `Linger=` untouched; the logged-out option stays
 * visible and is not supported by this increment.
 */
export function ServiceStep({ onDone }: { onDone: (status: ServiceStatus) => void }) {
  const status = useQuery(serviceStatusQuery());
  const install = useMutation(installServiceMutation());
  const failure =
    install.error instanceof ApiError
      ? install.error.code === 'service_mode_unavailable'
        ? 'The service choice is not open in this build yet: the installation order is not settled. Nothing was installed.'
        : install.error.message
      : install.error === null
        ? null
        : 'The service could not be installed.';
  const lingering = status.data?.lingering === true;

  const chooseSession = async () => {
    const result = await install.mutateAsync().catch(() => null);
    if (result !== null) onDone(result);
  };

  if (status.isPending) {
    return (
      <section className="ry-column" aria-busy="true">
        <p className="ry-loading">Checking the machine…</p>
      </section>
    );
  }

  return (
    <section className="ry-column" data-onboarding-step="service">
      <h1 className="ry-title">When you log out, should RobotYard keep working?</h1>
      <p className="ry-subtitle">
        RobotYard runs as a background service on this computer. Choose whether it stops with your session or
        keeps going.
      </p>
      <div className="ry-card-list" role="group" aria-label="Service session mode">
        <button
          type="button"
          className="ry-choice"
          data-session-mode="session"
          disabled={install.isPending}
          onClick={() => void chooseSession()}
        >
          <span>
            <span className="ry-choice-title">
              Only while I&apos;m logged in{' '}
              <span className="ry-choice-mark" data-recommended>
                Recommended
              </span>
            </span>
            <span className="ry-choice-detail">
              RobotYard stops when you log out and starts again when you log back in. Locking the screen keeps it
              running.
            </span>
            {lingering && (
              <span className="ry-choice-detail" data-linger-note>
                Lingering is already on for your account: this choice turns it off, so your other user services
                also stop when you log out.
              </span>
            )}
          </span>
          <span className="ry-choice-mark" aria-hidden>
            &rarr;
          </span>
        </button>
        <button type="button" className="ry-choice" data-session-mode="always" disabled>
          <span>
            <span className="ry-choice-title">Even when I&apos;m logged out</span>
            <span className="ry-choice-detail">
              Routines, night tasks and webhooks keep running with nobody at the screen, as long as the computer
              is on. Not available in this version.
            </span>
          </span>
          <span className="ry-choice-mark">Unavailable</span>
        </button>
      </div>
      <p role="status" aria-live="polite" className="ry-status" data-service-status>
        {failure ?? ''}
      </p>
      <p className="ry-note">You can change this at any time from the installation settings.</p>
    </section>
  );
}
