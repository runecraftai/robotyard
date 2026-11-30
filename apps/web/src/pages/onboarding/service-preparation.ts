/**
 * Whether the user service really is registered, read from what the machine
 * says — never from a mode file, a cached answer or the success of the click
 * that asked for it.
 *
 * A registered, enabled `systemd --user` unit is the day-one gate. `offSession`
 * is the machine's own answer to "does this outlive the session?": `false` is
 * the logged-in unit the onboarding installs, `true` is an already-lingering
 * unit whose choice is durable. `null` (the daemon could not read it) is **not**
 * evidence of a working unit: the step stays blocked with local guidance.
 *
 * A Linux without systemd runs portable: there is no service to choose, and the
 * step shows the blocked preparation card instead of a portable bypass into the
 * agent.
 */
import type { ServiceStatus } from '@robotyard/contracts';

export type ServicePhase =
  /** The status has not answered yet. */
  | 'checking'
  /** The machine says a service is registered and enabled: nothing to ask. */
  | 'prepared'
  /** The choice is due: both rows, nothing preselected. */
  | 'ask'
  /** This machine cannot run the service (no supported supervisor). */
  | 'unsupported';

export function servicePhase(status: ServiceStatus | undefined, pending: boolean): ServicePhase {
  if (status === undefined) return pending ? 'checking' : 'unsupported';
  if (status.sessionModeSupported === false) return 'unsupported';
  return servicePrepared(status) ? 'prepared' : 'ask';
}

/** A registered unit whose off-session answer the machine actually read. */
export function servicePrepared(status: ServiceStatus | undefined): boolean {
  return status !== undefined && status.installed === true && status.offSession !== null;
}

/** What the screen shows after an install attempt that did not verify. */
export type PreparationFailure = 'not_registered' | 'not_enabled' | 'unsupported';

/**
 * The failure a fresh status read proves, or `null` when the unit is there.
 * `ok:false` alone is not failure: it tracks "active now", not "registered".
 */
export function preparationFailure(status: ServiceStatus | undefined): PreparationFailure | null {
  if (status === undefined) return 'not_registered';
  if (status.sessionModeSupported === false) return 'unsupported';
  if (status.installed !== true) return 'not_registered';
  if (status.offSession === null) return 'not_enabled';
  return null;
}

/** The fixed local guidance a blocked card shows; never daemon output. */
export function preparationHelp(failure: PreparationFailure): string {
  if (failure === 'unsupported') {
    return 'This machine has no supported user service, so RobotYard cannot be kept running in the background here. Run RobotYard in a terminal instead.';
  }
  if (failure === 'not_enabled') {
    return 'The service is registered but the machine would not confirm it is enabled. Run robot service status in a terminal on this machine, then try again.';
  }
  return 'The service was not registered. Run robot service install in a terminal on this machine, then try again.';
}
