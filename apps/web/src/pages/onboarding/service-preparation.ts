/**
 * Whether the user service really is registered, read from what the machine
 * says — never from a mode file, a cached answer or the success of the click
 * that asked for it.
 *
 * A registered, enabled `systemd --user` unit is the day-one gate. `offSession`
 * is the machine's own answer to "does this outlive the session?": `false` is
 * the logged-in unit the onboarding asks for, `true` means the machine still
 * keeps it running after logout — the session answer did not take effect, so it
 * is a failure with its own guidance, not a second kind of success. `null` (the
 * daemon could not read it) is **not** evidence of a working unit either.
 *
 * `foreign` says the unit in place belongs to another installation; that is a
 * third state with its own line, never the generic "install it" advice.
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

/**
 * A registered unit the machine confirmed stops with the session. Only that
 * answer is the gate: a lingering unit means the logged-in-only choice did not
 * take effect, and accepting it here is how a failed `disable-linger` advanced.
 */
export function servicePrepared(status: ServiceStatus | undefined): boolean {
  return status !== undefined
    && status.sessionModeSupported !== false
    && status.installed === true
    && status.offSession === false;
}

/** What the screen shows after an install attempt that did not verify. */
export type PreparationFailure = 'not_registered' | 'not_enabled' | 'linger_on' | 'foreign' | 'unsupported';

/**
 * Whether the Background question owes the source's own linger warning. The
 * linger bit alone is the fact the source reads (`background.tsx:43-49,100-104`):
 * the warning is about what answering "Only while I'm logged in" will do to the
 * whole user manager, so it stands before the click even when this build's unit
 * is not registered yet (criterion 25). A foreign unit is not ours to warn
 * about.
 */
export function lingerWarning(status: ServiceStatus | undefined): boolean {
  return status !== undefined && status.foreign !== true && status.lingering === true;
}

/**
 * The failure a fresh status read proves, or `null` when the unit is there.
 * `ok:false` alone is not failure: it tracks "active now", not "registered".
 */
export function preparationFailure(status: ServiceStatus | undefined): PreparationFailure | null {
  if (status === undefined) return 'not_registered';
  if (status.sessionModeSupported === false) return 'unsupported';
  if (status.foreign === true) return 'foreign';
  if (status.installed !== true) return 'not_registered';
  if (status.offSession === null) return 'not_enabled';
  if (status.offSession === true) return 'linger_on';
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
  if (failure === 'linger_on') {
    return 'The service is registered, but the machine still keeps it running after you log out: the logged-in-only choice did not take effect. Run robot service status in a terminal on this machine, then try again.';
  }
  if (failure === 'foreign') {
    return 'The service registered on this machine belongs to another RobotYard installation, so it was not touched. Run robot service status from that installation, or remove it there, then try again.';
  }
  return 'The service was not registered. Run robot service install in a terminal on this machine, then try again.';
}
