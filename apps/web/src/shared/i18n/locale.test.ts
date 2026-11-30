import { describe, expect, it } from 'vitest';

import {
  LOCALES,
  parseLocale,
  readLocaleChoice,
  selectableLocales,
  localeDirection,
  readFirstRunScheme,
  writeFirstRunScheme,
  clearFirstRunScheme,
  FIRST_RUN_SCHEME_KEY,
} from './locale.ts';

/** A `Storage` stand-in: the browser's is not available in this test runner. */
function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => void values.delete(key),
    setItem: (key: string, value: string) => void values.set(key, value),
  } as Storage;
}

describe('the languages on offer', () => {
  it('lists English first, then by tag', () => {
    expect(selectableLocales().map((info) => info.tag)).toEqual([
      'en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'zh-CN',
    ]);
  });

  it('keeps the source casing of a regional tag and resolves it case-insensitively', () => {
    expect(parseLocale('pt-br')).toBe('pt-BR');
    expect(parseLocale('zh-CN')).toBe('zh-CN');
    expect(parseLocale('pt-PT')).toBe('en');
    expect(parseLocale(null)).toBe('en');
  });

  it('reads the choice from the cookie, English when absent', () => {
    expect(readLocaleChoice('a=1; robotyard-locale=fr; b=2')).toBe('fr');
    expect(readLocaleChoice('')).toBe('en');
  });

  it('gives every locale a direction (all eleven are left-to-right)', () => {
    expect(LOCALES.map((info) => localeDirection(info.tag)).every((dir) => dir === 'ltr')).toBe(true);
  });
});

describe("the first run's scheme stash", () => {
  it('round-trips a valid scheme and ignores anything else', () => {
    const storage = memoryStorage();
    expect(readFirstRunScheme(storage)).toBeNull();
    writeFirstRunScheme('light', storage);
    expect(storage.getItem(FIRST_RUN_SCHEME_KEY)).toBe('light');
    expect(readFirstRunScheme(storage)).toBe('light');
    storage.setItem(FIRST_RUN_SCHEME_KEY, 'purple');
    expect(readFirstRunScheme(storage)).toBeNull();
    clearFirstRunScheme(storage);
    expect(readFirstRunScheme(storage)).toBeNull();
  });
});
