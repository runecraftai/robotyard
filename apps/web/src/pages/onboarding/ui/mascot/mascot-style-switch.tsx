/**
 * The 3D / 2D switch, shown on the splash as the source shows it: two pressed
 * buttons in one group, no progress move, the scene redraws at once.
 */
import type { ReactElement } from 'react';

import { MASCOT_STYLES, useMascot3D, useMascotStyle, useWebGL2 } from './mascot-style-pref.ts';

export function MascotStyleSwitch(): ReactElement | null {
  const [style, setStyle] = useMascotStyle();
  const webgl = useWebGL2();
  useMascot3D();
  if (!webgl) return null;
  return (
    <div role="group" aria-label="Mascot style" className="ry-style-switch">
      {MASCOT_STYLES.map((choice) => (
        <button
          key={choice}
          type="button"
          data-mascot-style={choice}
          aria-pressed={style === choice}
          onClick={() => setStyle(choice)}
          className="ry-style-switch-button"
        >
          {choice === '3d' ? '3D' : '2D'}
        </button>
      ))}
    </div>
  );
}
