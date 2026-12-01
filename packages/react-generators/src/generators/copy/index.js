import { ERROR_CODES, LoomError } from '@link-loom/devkit';

import { addCopy, copyTreeAt, projectLocales, requireWebapp, within } from '../shared/project.js';

/** `add copy`: one text in every dictionary; a key that exists is a conflict unless --replace rewrites it. */
export default async function copyGenerator(tree, options, context = {}) {
  requireWebapp(context.project, 'copy');
  const missing = projectLocales(context.project).filter((locale) => !options[locale]);
  if (missing.length) {
    throw new LoomError(
      ERROR_CODES.validation,
      `add copy needs the text in every language of the app: ${missing.join(', ')}`,
      {
        missing,
        problems: missing.map((field) => ({ field, message: 'required by loom.json locales' })),
      },
    );
  }

  const values = Object.fromEntries(projectLocales(context.project).map((locale) => [locale, options[locale]]));
  addCopy(within(tree, context.directory), copyTreeAt(options.key, values), {
    owned: [options.key],
    replace: options.replace,
  });
  return { warnings: [], project: { copy: { key: options.key } }, next: [] };
}
