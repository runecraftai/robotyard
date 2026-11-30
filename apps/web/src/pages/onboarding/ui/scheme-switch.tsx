/**
 * Light or dark, at the top of every onboarding step, as the source shows it.
 *
 * Before an account exists the pick is a browser preview, stashed so a reload
 * keeps it and sent with `POST /api/auth/setup`. Once an account exists it is
 * the account's answer: `PUT /api/prefs` through the slice's factory, and a
 * refusal restores the last confirmed theme instead of claiming the change.
 */
import { useEffect, useState, type ReactElement } from 'react';

import { useMutation, useQuery } from '@tanstack/react-query';

import type { ColorScheme } from '@robotyard/contracts';

import { sessionQuery } from '../../session/index.ts';
import {
  applyScheme,
  clearFirstRunScheme,
  currentScheme,
  writeFirstRunScheme,
} from '../../../shared/i18n/locale.ts';
import { saveSchemeMutation } from '../index.ts';

const CHOICES: readonly { scheme: ColorScheme; label: string }[] = [
  { scheme: 'light', label: 'Light' },
  { scheme: 'dark', label: 'Dark' },
];

export function SchemeSwitch(): ReactElement {
  const me = useQuery(sessionQuery());
  const save = useMutation(saveSchemeMutation());
  const signedIn = me.data?.user != null;
  const [scheme, setScheme] = useState<ColorScheme>(() => currentScheme());

  // The account's answer is durable: when the session lands, the screen follows
  // it, and the anonymous stash goes away.
  useEffect(() => {
    const preferred = me.data?.prefs.scheme;
    if (me.data?.user == null || preferred === undefined) return;
    setScheme(preferred);
    applyScheme(preferred);
    clearFirstRunScheme();
  }, [me.data]);

  const choose = async (next: ColorScheme): Promise<void> => {
    if (next === scheme) return;
    const previous = scheme;
    setScheme(next);
    applyScheme(next);
    writeFirstRunScheme(next);
    if (!signedIn) return;
    try {
      const confirmed = await save.mutateAsync(next);
      setScheme(confirmed.scheme);
      applyScheme(confirmed.scheme);
      writeFirstRunScheme(confirmed.scheme);
    } catch {
      setScheme(previous);
      applyScheme(previous);
    }
  };

  return (
    <div role="group" aria-label="Light or dark mode" className="ry-scheme-switch">
      {CHOICES.map((choice) => (
        <button
          key={choice.scheme}
          type="button"
          data-scheme={choice.scheme}
          aria-pressed={scheme === choice.scheme}
          aria-label={choice.label}
          title={choice.label}
          onClick={() => void choose(choice.scheme)}
          className="ry-scheme-switch-button"
        >
          {choice.scheme === 'light' ? <SunIcon /> : <MoonIcon />}
        </button>
      ))}
    </div>
  );
}

function SunIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z" />
    </svg>
  );
}
