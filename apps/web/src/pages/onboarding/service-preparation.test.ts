import { describe, expect, it } from 'vitest';

import type { ServiceStatus } from '@robotyard/contracts';

import { lingerWarning, preparationFailure, preparationHelp, servicePhase, servicePrepared } from './service-preparation.ts';

const status = (over: Partial<ServiceStatus> = {}): ServiceStatus => ({
  ok: true,
  installed: true,
  offSession: false,
  lingering: false,
  sessionMode: 'session',
  sessionModeSupported: true,
  foreign: false,
  reason: null,
  ...over,
});

describe('the service gate reads the machine, not the click', () => {
  it('asks only when no registered unit the machine confirmed exists', () => {
    expect(servicePhase(status({ installed: false }), false)).toBe('ask');
    expect(servicePhase(status(), false)).toBe('prepared');
    expect(servicePhase(undefined, true)).toBe('checking');
  });

  it('treats an unknown off-session answer as not ready', () => {
    expect(servicePrepared(status({ offSession: null }))).toBe(false);
    expect(preparationFailure(status({ offSession: null }))).toBe('not_enabled');
  });

  it('never records a lingering unit as the logged-in choice', () => {
    // A failed `disable-linger` leaves the machine keeping the service alive
    // after logout: the choice did not take effect, so it is a failure with its
    // own guidance, not a second kind of success.
    const lingering = status({ offSession: true, lingering: true, sessionMode: 'always' });
    expect(servicePrepared(lingering)).toBe(false);
    expect(servicePhase(lingering, false)).toBe('ask');
    expect(preparationFailure(lingering)).toBe('linger_on');
    expect(preparationHelp('linger_on')).toMatch(/still keeps it running after you log out/);
  });

  it('names another installation\'s unit instead of offering the generic install line', () => {
    const foreign = status({ installed: false, foreign: true });
    expect(servicePrepared(foreign)).toBe(false);
    expect(preparationFailure(foreign)).toBe('foreign');
    expect(preparationHelp('foreign')).toMatch(/belongs to another RobotYard installation/);
    expect(preparationHelp('foreign')).not.toMatch(/was not registered/);
  });

  it('recognizes a registered unit even when ok:false (it tracks active, not registered)', () => {
    expect(servicePrepared(status({ ok: false }))).toBe(true);
    expect(preparationFailure(status({ ok: false }))).toBeNull();
  });

  it('never pretends a failed or unsupported install is ready', () => {
    expect(preparationFailure(status({ installed: false, ok: false }))).toBe('not_registered');
    expect(preparationFailure(status({ sessionModeSupported: false }))).toBe('unsupported');
    expect(servicePhase(status({ sessionModeSupported: false }), false)).toBe('unsupported');
    // A machine without a supervisor cannot honour the choice, whatever else it says.
    expect(servicePrepared(status({ sessionModeSupported: false }))).toBe(false);
  });

  it('shows fixed local guidance, never daemon output', () => {
    expect(preparationFailure(status({ installed: false }))).toBe('not_registered');
    expect(preparationHelp('not_registered')).toMatch(/robot service install/);
    expect(preparationHelp('not_enabled')).toMatch(/robot service status/);
  });

  it('owes the linger warning on the lingering bit alone, before the choice', () => {
    // The exact state the second review reproduced: not registered yet, the
    // account already lingers. The source warns here, and so must this step.
    expect(lingerWarning(status({ installed: false, offSession: null, lingering: true, sessionMode: null }))).toBe(true);
    expect(lingerWarning(status({ lingering: true }))).toBe(true);
    // Nothing to warn about without the bit, on an unread answer, or for another
    // installation's unit.
    expect(lingerWarning(status({ lingering: false }))).toBe(false);
    expect(lingerWarning(status({ lingering: null }))).toBe(false);
    expect(lingerWarning(undefined)).toBe(false);
    expect(lingerWarning(status({ lingering: true, foreign: true }))).toBe(false);
  });
});
