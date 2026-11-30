/**
 * The browser's i18n: a plain module function, not a hook or a context.
 *
 * English ships in the bundle (`t()` is synchronous and some modules call it
 * while they load); every other language loads on demand from its own JSON chunk
 * through a static list of imports — no locale compiler, no network loader.
 *
 * A language that is still loading, whose chunk fails, or whose load was
 * superseded by a later request never changes the visible language: only the
 * latest requested language can become active, so a drag across six rows cannot
 * repaint the screen with the fifth language it crossed.
 */
export type Dictionary = { [key: string]: string | Dictionary };

/** A canonical tag of a language present (`en`, `pt-BR`). */
export type LocaleTag = string;

/** The source language: every key exists in it, every lookup ends with it. */
export const SOURCE_LOCALE: LocaleTag = 'en';

import en from './locales/en.json';

const LOADERS: Readonly<Record<string, () => Promise<{ default: Dictionary }>>> = {
  en: () => import('./locales/en.json'),
  de: () => import('./locales/de.json'),
  es: () => import('./locales/es.json'),
  fr: () => import('./locales/fr.json'),
  it: () => import('./locales/it.json'),
  ja: () => import('./locales/ja.json'),
  ko: () => import('./locales/ko.json'),
  nl: () => import('./locales/nl.json'),
  pl: () => import('./locales/pl.json'),
  'pt-BR': () => import('./locales/pt-br.json'),
  'zh-CN': () => import('./locales/zh-cn.json'),
};

const dictionaries = new Map<LocaleTag, Dictionary>([[SOURCE_LOCALE, en as Dictionary]]);
const pending = new Map<LocaleTag, Promise<void>>();
let current: LocaleTag = SOURCE_LOCALE;
/** The latest language asked for: an older chunk that lands late is not shown. */
let latest = 0;

/** The language the screen is in. */
export function getLocale(): LocaleTag {
  return current;
}

/**
 * Loads `tag` (its own chunk only: English is already there) and makes it the
 * active language when it is still the latest request.
 *
 * Returns the active language, or `null` when the load failed or a later request
 * superseded it — the caller keeps what is on screen and may try again.
 */
export async function loadLocale(tag: LocaleTag): Promise<LocaleTag | null> {
  const mine = ++latest;
  if (tag === current && dictionaries.has(tag)) return current;
  const loader = LOADERS[tag];
  if (loader === undefined) return null;
  try {
    if (!dictionaries.has(tag)) {
      let loading = pending.get(tag);
      if (loading === undefined) {
        loading = loader()
          .then((module) => {
            dictionaries.set(tag, module.default);
          })
          .finally(() => {
            pending.delete(tag);
          });
        pending.set(tag, loading);
      }
      await loading;
    }
  } catch {
    // A chunk that failed is not cached: trying the same language again retries it.
    return null;
  }
  if (mine !== latest) return null;
  current = tag;
  return current;
}

/** Sets the active language without loading (tests and the initial English). */
export function setLocale(tag: LocaleTag): void {
  if (dictionaries.has(tag)) current = tag;
}

function lookup(dictionary: Dictionary, key: string): string | null {
  let node: string | Dictionary | undefined = dictionary;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return null;
    node = node[part];
  }
  return typeof node === 'string' ? node : null;
}

/** `{name}` placeholders, filled by the caller's values; unknown ones stay written. */
function interpolate(message: string, vars: Readonly<Record<string, string | number>> | undefined): string {
  if (vars === undefined) return message;
  return message.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/**
 * The text of `key` in the active language, falling back to English, then to the
 * key itself. A missing translation reads as English; it never throws.
 */
export function t(key: string, vars?: Readonly<Record<string, string | number>>): string {
  const chain = current === SOURCE_LOCALE ? [SOURCE_LOCALE] : [current, SOURCE_LOCALE];
  for (const tag of chain) {
    const dictionary = dictionaries.get(tag);
    const found = dictionary === undefined ? null : lookup(dictionary, key);
    if (found !== null) return interpolate(found, vars);
  }
  return key;
}

/** Whether the active language has its own text for `key` (a report, never a gate). */
export function hasTranslation(key: string): boolean {
  const dictionary = dictionaries.get(current);
  return dictionary !== undefined && lookup(dictionary, key) !== null;
}
