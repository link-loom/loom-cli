import {
  DEFAULT_LOCALES,
  fieldFor,
  listJoin,
  localeTemplateData,
  projectLocales,
  resolveLocales,
  shareTaglineLocale,
} from '../src/generators/shared/locales.js';

describe('locales', () => {
  it('reads the languages of a project, the default two when loom.json has none', () => {
    expect(projectLocales({ locales: ['zh', 'en', 'es'] })).toEqual(['en', 'es', 'zh']);
    expect(projectLocales({})).toEqual([...DEFAULT_LOCALES]);
    expect(projectLocales(undefined)).toEqual(['en', 'es']);
  });

  it('requires English and the default language', () => {
    expect(resolveLocales({ locales: ['zh', 'en'], defaultLocale: 'zh' })).toEqual(['en', 'zh']);
    expect(() => resolveLocales({ locales: ['es', 'zh'], defaultLocale: 'es' })).toThrow(/must include en/);
    expect(() => resolveLocales({ locales: ['en', 'es'], defaultLocale: 'zh' })).toThrow(/not one of the locales/);
  });

  it('names per-language fields, joins lists and picks the share image tagline', () => {
    expect(fieldFor('title', 'zh')).toBe('titleZh');
    expect(listJoin(['a'])).toBe('a');
    expect(listJoin(['a', 'b'])).toBe('a and b');
    expect(listJoin(['a', 'b', 'c'], 'or')).toBe('a, b or c');
    expect(shareTaglineLocale('es')).toBe('es');
    expect(shareTaglineLocale('zh')).toBe('en');
  });

  it('writes the template shapes: two languages as they always were, three with every branch', () => {
    const quote = (value) => `'${value}'`;
    const two = localeTemplateData(['en', 'es']);
    const three = localeTemplateData(['en', 'es', 'zh']);

    expect(two.byLocale((locale) => quote(locale.toUpperCase()))).toBe("locale === 'es' ? 'ES' : 'EN'");
    expect(three.byLocale((locale) => quote(locale))).toBe("locale === 'es' ? 'es' : locale === 'zh' ? 'zh' : 'en'");
    expect(two.alternatesOf('/')).toBe("en: '/en/', es: '/es/'");
    expect(three.labelOf({ en: 'A', es: 'B', zh: 'C' }, quote)).toBe("{ en: 'A', es: 'B', zh: 'C' }");
    expect([two.everyLanguage, three.everyLanguage]).toEqual(['both languages', 'every language']);
    expect([two.cjk, three.cjk]).toEqual([false, true]);
  });
});
