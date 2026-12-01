import { ERROR_CODES, LoomError, appendToArray } from '@link-loom/devkit';

import { camelCase } from '../entity/naming.js';
import {
  FILES,
  SUPPORTED_LOCALES,
  addCopy,
  addIcon,
  fallbackWarnings,
  localized,
  projectLocales,
  readRequired,
  requireWebapp,
  within,
} from '../shared/project.js';

/** `add platform-section`: a card on a platform's page of Advanced settings, and its copy. */
export default async function platformSectionGenerator(tree, options, context = {}) {
  requireWebapp(context.project, 'platform-section');
  if (!(context.project.layers || []).includes('stoneos')) {
    throw new LoomError(
      ERROR_CODES.notAvailable,
      'Platform pages come with the stoneos layer, which this app does not have',
    );
  }

  const files = within(tree, context.directory);
  const key = camelCase(options.id);
  const copyPath = `platforms.sections.${options.platform}.${key}`;
  const copyOf = (title, description) => ({
    platforms: { sections: { [options.platform]: { [key]: { title, description } } } },
  });
  const titles = localized(options, 'title');
  const descriptions = localized(options, 'description');
  addCopy(
    files,
    Object.fromEntries(SUPPORTED_LOCALES.map((locale) => [locale, copyOf(titles[locale], descriptions[locale])])),
    { owned: [copyPath] },
  );
  addIcon(files, options.icon);
  const element = `{ id: "${options.id}", to: "${options.to}", titleKey: "${copyPath}.title", descriptionKey: "${copyPath}.description", icon: "${options.icon}" }`;
  files.overwrite(
    FILES.platformSections,
    appendToArray(readRequired(files, FILES.platformSections), {
      name: 'PLATFORM_SECTIONS',
      path: [options.platform],
      element,
      id: options.id,
      file: FILES.platformSections,
    }),
  );
  return {
    warnings: fallbackWarnings(projectLocales(context.project), options, ['title', 'description']),
    project: { platformSection: { platform: options.platform, id: options.id } },
    next: ['npm run verify'],
  };
}
