/**
 * The welcome (mockup screen `splash`): the title, the subtitle and the language
 * roller — the first thing asked is the language every next screen will speak.
 * "Continue" opens the local account.
 *
 * The mascot heap that the source piles against both edges is **held**: the
 * product's mascot family is being decided elsewhere, and this slice does not
 * port it or improvise a substitute. The stage, the copy, the roller and the
 * advance are the source's; the picture is not.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { t } from '../../../shared/i18n/index.ts';
import { selectableLocales, readLocaleChoice } from '../../../shared/i18n/locale.ts';
import { applyLanguage } from '../language.ts';
import { LanguageRoller } from './language-roller.tsx';
import { OnboardingShell } from './onboarding-shell.tsx';

export function SplashStep({ onDone }: { onDone: () => void }): ReactElement {
  const roller = useRef<HTMLDivElement>(null);
  const languages = useMemo(() => selectableLocales(), []);
  const [language, setLanguage] = useState(() => readLocaleChoice(typeof document === 'undefined' ? '' : document.cookie));

  useEffect(() => {
    // Once the words have risen: the keyboard turns the roller straight away.
    const focus = window.setTimeout(() => roller.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true }), 2000);
    return () => window.clearTimeout(focus);
  }, []);

  const changeLanguage = (tag: string): void => {
    void applyLanguage(tag, typeof document === 'undefined' ? { cookie: '', documentElement: { lang: 'en', dir: 'ltr' } } : document).then(setLanguage);
  };

  return (
    <OnboardingShell step="splash" dots={null} canGoBack={false}>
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
            onConfirm={onDone}
            className="ry-roller-splash"
          />
          <button type="button" className="ry-button ry-button-lg" onClick={onDone}>
            {t('onboarding.continue')}
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>
    </OnboardingShell>
  );
}
