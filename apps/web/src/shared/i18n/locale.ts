/**
 * Which language and which colour scheme the screen is in.
 *
 * The language is offered as the eleven languages of the source onboarding, each
 * in its own name: English first, then by tag. The explicit choice is stashed in
 * a cookie so the next document opens in it; nothing here is authority.
 *
 * The scheme is the token pair `@robotyard/ui` publishes, selected through
 * `data-theme`. The first run's pick is stashed (it is the scheme the account
 * step sends with `POST /api/auth/setup`); once an account exists, the daemon's
 * `prefs.scheme` is the durable answer and the stash is cleared.
 */
import type { ColorScheme } from '@robotyard/contracts';

import { SOURCE_LOCALE } from './index.ts';

export type TextDirection = 'ltr' | 'rtl';

export type LocaleInfo = {
  /** Canonical BCP 47 tag, the name of its chunk (`pt-BR`). */
  tag: string;
  /** Native name, shown as is in the roller. */
  name: string;
  dir: TextDirection;
};

/** The languages of the roller, in the source's order-independent catalog. */
export const LOCALES: readonly LocaleInfo[] = [
  { tag: 'en', name: 'English', dir: 'ltr' },
  { tag: 'de', name: 'Deutsch', dir: 'ltr' },
  { tag: 'es', name: 'Español', dir: 'ltr' },
  { tag: 'fr', name: 'Français', dir: 'ltr' },
  { tag: 'it', name: 'Italiano', dir: 'ltr' },
  { tag: 'ja', name: '日本語', dir: 'ltr' },
  { tag: 'ko', name: '한국어', dir: 'ltr' },
  { tag: 'nl', name: 'Nederlands', dir: 'ltr' },
  { tag: 'pl', name: 'Polski', dir: 'ltr' },
  { tag: 'pt-BR', name: 'Português (Brasil)', dir: 'ltr' },
  { tag: 'zh-CN', name: '简体中文', dir: 'ltr' },
];

export const LOCALE_COOKIE = 'robotyard-locale';

/** The languages offered: English first, then by tag. */
export function selectableLocales(catalog: readonly LocaleInfo[] = LOCALES): LocaleInfo[] {
  return [...catalog].sort((a, b) =>
    a.tag === SOURCE_LOCALE ? -1 : b.tag === SOURCE_LOCALE ? 1 : a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0,
  );
}

export function localeInfo(tag: string, catalog: readonly LocaleInfo[] = LOCALES): LocaleInfo | undefined {
  return catalog.find((info) => info.tag === tag);
}

export function localeDirection(tag: string): TextDirection {
  return localeInfo(tag)?.dir ?? 'ltr';
}

/** A well-formed tag present in the catalog, kept as written; anything else is English. */
export function parseLocale(value: string | null | undefined, catalog: readonly LocaleInfo[] = LOCALES): string {
  if (typeof value !== 'string' || value === '') return SOURCE_LOCALE;
  const found = catalog.find((info) => info.tag.toLowerCase() === value.toLowerCase());
  return found?.tag ?? SOURCE_LOCALE;
}

/** What the browser stores for a choice: a cookie for the next document. */
export function localeCookie(tag: string): string {
  return `${LOCALE_COOKIE}=${encodeURIComponent(tag)}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/** The choice stored in a `document.cookie` string, or English. */
export function readLocaleChoice(cookie: string, catalog: readonly LocaleInfo[] = LOCALES): string {
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === LOCALE_COOKIE) return parseLocale(decodeURIComponent(rest.join('=')), catalog);
  }
  return SOURCE_LOCALE;
}

/** The scheme the first run picked, before an account exists to hold it. */
export const FIRST_RUN_SCHEME_KEY = 'robotyard.first-run-scheme';

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readFirstRunScheme(storage: Storage | null = browserStorage()): ColorScheme | null {
  try {
    const value = storage?.getItem(FIRST_RUN_SCHEME_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function writeFirstRunScheme(scheme: ColorScheme, storage: Storage | null = browserStorage()): void {
  try {
    storage?.setItem(FIRST_RUN_SCHEME_KEY, scheme);
  } catch {
    // A browser that refuses storage keeps the choice in memory for this page.
  }
}

export function clearFirstRunScheme(storage: Storage | null = browserStorage()): void {
  try {
    storage?.removeItem(FIRST_RUN_SCHEME_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Paints the scheme through the attribute the tokens resolve from. */
export function applyScheme(scheme: ColorScheme, root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement): void {
  if (root !== null) root.dataset['theme'] = scheme;
}

/** The scheme on screen, or the operating system's preference. */
export function currentScheme(root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement): ColorScheme {
  const painted = root?.dataset['theme'];
  if (painted === 'light' || painted === 'dark') return painted;
  return prefersDark() ? 'dark' : 'light';
}

export function prefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * The scheme a fresh document opens in: the signed-in account's preference when
 * there is one, else the first run's stash, else the system.
 */
export function initialScheme(accountScheme: ColorScheme | null | undefined): ColorScheme {
  return accountScheme ?? readFirstRunScheme() ?? (prefersDark() ? 'dark' : 'light');
}
