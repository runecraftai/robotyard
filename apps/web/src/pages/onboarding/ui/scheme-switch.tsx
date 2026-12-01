/**
 * Light or dark, at the top of every onboarding step, as the source shows it.
 *
 * Before an account exists the pick is a browser preview, stashed so a reload
 * keeps it and sent with `POST /api/auth/setup`. Once an account exists it is
 * the account's answer: `PUT /api/prefs` through the slice's factory, and the
 * screen follows the session query's confirmed value — never its own click. A
 * signed-in attempt writes no first-run stash, and a refusal reconciles that
 * query so the theme goes back to what the account really holds.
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
  // A signed-in screen draws the account's own answer; the anonymous preview is
  // the only local state, because there is no account to hold one yet.
  const stored = signedIn ? me.data?.prefs.scheme : undefined;
  const [preview, setPreview] = useState<ColorScheme>(() => currentScheme());
  const scheme = stored ?? preview;

  useEffect(() => {
    applyScheme(scheme);
    // The account now holds the theme: the anonymous preview is spent.
    if (signedIn) clearFirstRunScheme();
  }, [scheme, signedIn]);

  const choose = async (next: ColorScheme): Promise<void> => {
    if (next === scheme) return;
    if (!signedIn) {
      setPreview(next);
      writeFirstRunScheme(next);
      return;
    }
    try {
      await save.mutateAsync(next);
    } catch {
      // The reconciliation below is the answer: the screen returns to the theme
      // the account still holds instead of keeping the refused one.
    } finally {
      save.reset();
      await me.refetch();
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
