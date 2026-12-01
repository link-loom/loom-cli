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

/** `add settings-section`: a card of Advanced settings and its copy. */
export default async function settingsSectionGenerator(tree, options, context = {}) {
  requireWebapp(context.project, 'settings-section');
  const files = within(tree, context.directory);
  const key = camelCase(options.id);
  const titleKey = `management.titles.${key}`;
  const descriptionKey = `management.sections.${key}`;
  const titles = localized(options, 'title');
  const descriptions = localized(options, 'description');
  addCopy(
    files,
    Object.fromEntries(
      SUPPORTED_LOCALES.map((locale) => [
        locale,
        { management: { titles: { [key]: titles[locale] }, sections: { [key]: descriptions[locale] } } },
      ]),
    ),
    { owned: [titleKey, descriptionKey] },
  );
  // The colour is a key of CARD_COLORS: the eight of the template or one the app added there.
  const cardColors = /export const CARD_COLORS = \{([\s\S]*?)\n\};/.exec(
    files.read('src/constants/theme.js', 'utf8') || '',
  );
  if (!cardColors || !new RegExp(`^\\s+${options.color}:`, 'm').test(cardColors[1])) {
    throw new LoomError(ERROR_CODES.validation, `CARD_COLORS has no colour "${options.color}"`, {
      problems: [{ field: 'color', message: 'add it to CARD_COLORS in src/constants/theme.js, or use one it has' }],
    });
  }

  addIcon(files, options.icon);
  const element = [
    '{',
    `    id: "${options.id}",`,
    `    to: "${options.to}",`,
    `    titleKey: "${titleKey}",`,
    `    descriptionKey: "${descriptionKey}",`,
    `    icon: "${options.icon}",`,
    `    color: "${options.color}",`,
    '  }',
  ].join('\n');
  files.overwrite(
    FILES.managementSections,
    appendToArray(readRequired(files, FILES.managementSections), {
      name: 'MANAGEMENT_SECTIONS',
      element,
      id: options.id,
      before: options.before,
      file: FILES.managementSections,
    }),
  );
  return {
    warnings: fallbackWarnings(projectLocales(context.project), options, ['title', 'description']),
    project: { settingsSection: { id: options.id, to: options.to } },
    next: ['npm run verify'],
  };
}
