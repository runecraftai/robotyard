/**
 * The onboarding's frame: one full-screen stage, the progress dots above it,
 * "Back" in one corner, the light/dark switch in the other (with the 3D / 2D
 * style switch beside it on the splash, whose heap shows the choice at once).
 *
 * The shell decides nothing about any step: it draws the frame and calls back.
 * The page decides which step is reachable from the daemon's answers.
 */
import type { ReactElement, ReactNode } from 'react';

import { SchemeSwitch } from './scheme-switch.tsx';
import { StyleSwitch } from './style-switch.tsx';
import type { MascotStyle } from './mascot-avalanche.tsx';

export type DotState = 'done' | 'current' | 'todo';

export type OnboardingShellProps = {
  /** The step's own name, for the tests and the styles. */
  step: string;
  /** One state per dot, or `null` when this step shows no dots (the splash). */
  dots: readonly DotState[] | null;
  canGoBack: boolean;
  onBack?: () => void;
  /** The splash fills the stage with its heap: the column is not centred by the shell. */
  bare?: boolean;
  /** The welcome's 3D/2D choice: only the splash renders the heap it repaints. */
  mascotStyle?: { value: MascotStyle; onChange: (style: MascotStyle) => void };
  children: ReactNode;
};

export function OnboardingShell({ step, dots, canGoBack, onBack, bare = false, mascotStyle, children }: OnboardingShellProps): ReactElement {
  const currentDot = dots === null ? -1 : dots.indexOf('current');
  return (
    <div className="ry-onboarding" data-onboarding-shell={step}>
      <div aria-hidden className="ry-onboarding-glow" />
      {dots !== null && (
        <div className="ry-dots">
          <span className="ry-sr-only">
            Step {currentDot + 1} of {dots.length}
          </span>
          {dots.map((state, index) => (
            <i key={index} aria-hidden data-dot={state} className={`ry-dot ry-dot-${state}`} />
          ))}
        </div>
      )}
      {canGoBack && onBack !== undefined && (
        <button type="button" className="ry-back" onClick={onBack}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m15 18-6-6 6-6" />
          </svg>
          Back
        </button>
      )}
      <div className="ry-onboarding-controls">
        {mascotStyle !== undefined && <StyleSwitch value={mascotStyle.value} onChange={mascotStyle.onChange} />}
        <SchemeSwitch />
      </div>
      <main className={bare ? 'ry-stage ry-stage-bare' : 'ry-stage'}>{children}</main>
    </div>
  );
}
