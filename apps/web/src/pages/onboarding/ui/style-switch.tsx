/**
 * 3D or 2D, beside the light/dark switch on the welcome (the source's
 * `MascotStyleToggle`): the avalanche repaints at once, and the step never
 * advances. The approved mascot family is a 2D canvas either way — 3D is the
 * depth style of that same canvas, not a second renderer and not WebGL — so no
 * browser is refused the choice, and the stored preference is irrelevant here:
 * the splash asks, it does not remember.
 */
import type { ReactElement } from 'react';

import { t } from '../../../shared/i18n/index.ts';

import type { MascotStyle } from './mascot-avalanche.tsx';

const CHOICES: readonly MascotStyle[] = ['3d', '2d'];

export function StyleSwitch({ value, onChange }: { value: MascotStyle; onChange: (style: MascotStyle) => void }): ReactElement {
  return (
    <div role="radiogroup" aria-label={t('onboarding.mascot.style')} className="ry-style-switch">
      {CHOICES.map((choice) => (
        <button
          key={choice}
          type="button"
          role="radio"
          aria-checked={value === choice}
          data-mascot-style={choice}
          title={t(`onboarding.mascot.${choice}`)}
          className="ry-style-switch-button"
          onClick={() => onChange(choice)}
        >
          {t(`onboarding.mascot.${choice}`)}
        </button>
      ))}
    </div>
  );
}
