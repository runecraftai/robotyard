/**
 * The welcome (mockup screen `splash`): mascots pour in and pile up against both
 * edges, the title rises between the heaps, and the language roller stands where
 * a "Get started" button would — the first thing asked is the language every
 * next screen will speak. "Continue" flings the mascots out and opens the local
 * account.
 *
 * The heaps are `robot-heads`, the product's mascot (decision of 2026-11-30):
 * the source's motion and timing, drawing library heads instead of Timon's.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { t } from '../../../shared/i18n/index.ts';
import { selectableLocales, readLocaleChoice } from '../../../shared/i18n/locale.ts';
import { usePrefersReducedMotion } from '../../../shared/ui/reduced-motion.ts';
import { applyLanguage } from '../language.ts';
import { LanguageRoller } from './language-roller.tsx';
import { MascotAvalanche, type MascotAvalancheHandle, type MascotStyle } from './mascot-avalanche.tsx';
import { OnboardingShell } from './onboarding-shell.tsx';

/** Long enough to see the mascots fly off, short enough not to wait for them. */
const LEAVE_MS = 650;

export function SplashStep({ onDone }: { onDone: () => void }): ReactElement {
  const avalanche = useRef<MascotAvalancheHandle>(null);
  const roller = useRef<HTMLDivElement>(null);
  const leaving = useRef<number | null>(null);
  const languages = useMemo(() => selectableLocales(), []);
  const [language, setLanguage] = useState(() => readLocaleChoice(typeof document === 'undefined' ? '' : document.cookie));
  // 3D/2D is the splash's own choice: the heap repaints at once, and the step
  // does not advance (criterion 23).
  const [style, setStyle] = useState<MascotStyle>('3d');
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    // Once the words have risen the keyboard turns the roller straight away — but
    // only while focus is still unclaimed: a person who already reached a control
    // (the light/dark switch, the roller itself) keeps it (criterion 23).
    const focus = window.setTimeout(() => {
      const active = document.activeElement;
      if (active !== null && active !== document.body) return;
      roller.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });
    }, 2000);
    return () => {
      window.clearTimeout(focus);
      if (leaving.current !== null) window.clearTimeout(leaving.current);
    };
  }, []);

  const start = (): void => {
    if (leaving.current !== null) return;
    // Reduced motion: no mascots flung across the screen, straight to the next step.
    if (reduced) {
      onDone();
      return;
    }
    avalanche.current?.scatter();
    leaving.current = window.setTimeout(onDone, LEAVE_MS);
  };

  const changeLanguage = (tag: string): void => {
    void applyLanguage(tag, typeof document === 'undefined' ? { cookie: '', documentElement: { lang: 'en', dir: 'ltr' } } : document).then(setLanguage);
  };

  return (
    <OnboardingShell step="splash" dots={null} canGoBack={false} bare mascotStyle={{ value: style, onChange: setStyle }}>
      <MascotAvalanche ref={avalanche} className="ry-avalanche" style={style} />
      <div className="ry-splash-column" data-onboarding-step="splash">
        <h1 className="ry-splash-title">{t('onboarding.splash.title')}</h1>
        <p className="ry-splash-subtitle">{t('onboarding.splash.subtitle')}</p>
        <div ref={roller} className="ry-splash-roller">
          <p className="ry-splash-language">{t('onboarding.language.title')}</p>
          <LanguageRoller
            languages={languages}
            value={language}
            label={t('onboarding.language.title')}
            onChange={changeLanguage}
            onConfirm={start}
            className="ry-roller-splash"
          />
          <button type="button" className="ry-button ry-button-lg" onClick={start}>
            {t('onboarding.continue')}
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
        {/* The source's own discoverability line: the heap can be grabbed. */}
        <p className="ry-splash-hint" data-grab-hint>
          {t('onboarding.splash.hint')}
        </p>
      </div>
    </OnboardingShell>
  );
}
