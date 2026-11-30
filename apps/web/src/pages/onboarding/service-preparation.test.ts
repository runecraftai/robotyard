import { describe, expect, it } from 'vitest';

import type { ServiceStatus } from '@robotyard/contracts';

import { preparationFailure, servicePhase, servicePrepared } from './service-preparation.ts';

const status = (over: Partial<ServiceStatus> = {}): ServiceStatus => ({
  ok: true,
  installed: true,
  offSession: false,
  lingering: false,
  sessionMode: 'session',
  sessionModeSupported: true,
  reason: null,
  ...over,
});

describe('the service gate reads the machine, not the click', () => {
  it('asks only when no registered, enabled unit exists', () => {
    expect(servicePhase(status({ installed: false }), false)).toBe('ask');
    expect(servicePhase(status(), false)).toBe('prepared');
    expect(servicePhase(undefined, true)).toBe('checking');
  });

  it('treats an unknown off-session answer as not ready', () => {
    expect(servicePrepared(status({ offSession: null }))).toBe(false);
    expect(preparationFailure(status({ offSession: null }))).toBe('not_enabled');
  });

  it('recognizes an enabled unit even when ok:false (it tracks active, not registered)', () => {
    expect(servicePrepared(status({ ok: false }))).toBe(true);
    expect(preparationFailure(status({ ok: false }))).toBeNull();
  });

  it('never pretends a failed or unsupported install is ready', () => {
    expect(preparationFailure(status({ installed: false, ok: false }))).toBe('not_registered');
    expect(preparationFailure(status({ sessionModeSupported: false }))).toBe('unsupported');
    expect(servicePhase(status({ sessionModeSupported: false }), false)).toBe('unsupported');
  });

  it('shows fixed local guidance, never daemon output', () => {
    expect(preparationFailure(status({ installed: false }))).toBe('not_registered');
  });
});
