import { ERROR_CODES, LoomError } from '@link-loom/devkit';

/** The languages a landing can ship, in the order every list of the site shows them. */
export const SUPPORTED_LOCALES = Object.freeze(['en', 'es', 'zh']);

/** The languages of a landing that does not choose (and of every landing made before `locales` existed). */
export const DEFAULT_LOCALES = Object.freeze(['en', 'es']);

/**
 * What the site needs to know about each language: its BCP 47 tag (dates, sitemap, structured data), its Open Graph
 * tag, the short label of the language switch, its own name, its name in English (structured data), the `lang` of the
 * page, the suffix of its blog post files, the suffix of the generators' per-language fields (`titleZh`) and whether
 * its script is Latin (the typeface that draws the share images has Latin glyphs only).
 */
export const LOCALE_META = Object.freeze({
  en: Object.freeze({
    bcp47: 'en-US',
    og: 'en_US',
    short: 'EN',
    native: 'English',
    englishName: 'English',
    htmlLang: 'en',
    suffix: '',
    field: 'En',
    latin: true,
  }),
  es: Object.freeze({
    bcp47: 'es-ES',
    og: 'es_ES',
    short: 'ES',
    native: 'Español',
    englishName: 'Spanish',
    htmlLang: 'es',
    suffix: '.es',
    field: 'Es',
    latin: true,
  }),
  zh: Object.freeze({
    bcp47: 'zh-CN',
    og: 'zh_CN',
    short: '中文',
    native: '简体中文',
    englishName: 'Chinese',
    htmlLang: 'zh-CN',
    suffix: '.zh',
    field: 'Zh',
    latin: false,
  }),
});

/** The languages of a project, from loom.json; a landing that never recorded them has the default two. */
export const projectLocales = (manifest) =>
  Array.isArray(manifest?.locales) && manifest.locales.length
    ? SUPPORTED_LOCALES.filter((locale) => manifest.locales.includes(locale))
    : [...DEFAULT_LOCALES];

/** The language of a share image's tagline: its own when the bundled typeface can draw it, English otherwise. */
export const shareTaglineLocale = (locale) => (LOCALE_META[locale].latin ? locale : 'en');

/** A generator's per-language field: fieldFor('title', 'zh') → 'titleZh'. */
export const fieldFor = (field, locale) => `${field}${LOCALE_META[locale].field}`;

/** 'a', 'a and b', 'a, b and c' */
export const listJoin = (items, conjunction = 'and') =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${conjunction} ${items[items.length - 1]}`;

/** The languages `create landing` was asked for, in the canonical order; English is always one of them. */
export const resolveLocales = ({ locales = DEFAULT_LOCALES, defaultLocale = 'en' }) => {
  if (!locales.includes('en')) {
    throw new LoomError(ERROR_CODES.validation, 'The locales must include en: English is the source of every text', {
      problems: [{ field: 'locales', message: 'must include en' }],
    });
  }

  if (!locales.includes(defaultLocale)) {
    throw new LoomError(
      ERROR_CODES.validation,
      `The default locale "${defaultLocale}" is not one of the locales (${locales.join(', ')})`,
      { problems: [{ field: 'defaultLocale', message: `one of ${locales.join(', ')}` }] },
    );
  }

  return SUPPORTED_LOCALES.filter((locale) => locales.includes(locale));
};

/**
 * What the templates need to write language-driven source: the languages, their metadata, and the few shapes the
 * generated code takes from them. With two languages every shape is the one the landing always had.
 */
export const localeTemplateData = (locales) => ({
  locales,
  localeMeta: LOCALE_META,
  /** `locale === 'es' ? <es> : <en>`: one branch per language other than English, English last. */
  byLocale: (valueOf, subject = 'locale') =>
    [
      ...locales
        .filter((locale) => locale !== 'en')
        .map((locale) => `${subject} === '${locale}' ? ${valueOf(locale)} : `),
      valueOf('en'),
    ].join(''),
  /** The inside of an `alternateLocales` object: `en: '/en/contact', es: '/es/contact'`. */
  alternatesOf: (path) => locales.map((locale) => `${locale}: '/${locale}${path}'`).join(', '),
  /** A label object: `{ en: 'Contact', es: 'Contacto' }`, with `quote` for each value. */
  labelOf: (label, quote) => `{ ${locales.map((locale) => `${locale}: ${quote(label[locale])}`).join(', ')} }`,
  everyLanguage: locales.length === 2 ? 'both languages' : 'every language',
  listJoin,
  cjk: locales.includes('zh'),
});
