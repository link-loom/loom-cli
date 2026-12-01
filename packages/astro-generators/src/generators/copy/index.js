import { ERROR_CODES, LoomError } from '@link-loom/devkit';

import { addCopy, copyTreeAt, requireLanding, within } from '../shared/project.js';
import { LOCALE_META, projectLocales } from '../shared/locales.js';

/**
 * `add copy`: one text in every dictionary of the site; a key that exists is a conflict unless --replace rewrites it.
 * English and Spanish are required by the schema; Chinese is required here, when the site has it.
 */
export default async function copyGenerator(tree, options, context = {}) {
  requireLanding(context.project, 'copy');
  const locales = projectLocales(context.project);
  const missing = locales.filter((locale) => !options[locale]);
  if (missing.length) {
    throw new LoomError(
      ERROR_CODES.validation,
      `This site is also in ${missing.map((locale) => LOCALE_META[locale].englishName).join(', ')}: pass ${missing.map((locale) => `--${locale}`).join(', ')}`,
      { missing, problems: missing.map((locale) => ({ field: locale, message: "required by the site's locales" })) },
    );
  }

  const ignored = Object.keys(LOCALE_META).filter((locale) => options[locale] && !locales.includes(locale));
  addCopy(within(tree, context.directory), copyTreeAt(options.key, options, locales), {
    owned: [options.key],
    replace: options.replace,
  });
  return {
    warnings: ignored.map((locale) => `--${locale} was ignored: loom.json does not list ${locale} among the locales`),
    project: { copy: { key: options.key } },
    next: [],
  };
}
