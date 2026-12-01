import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ERROR_CODES, LoomError, appendToArray, renderTemplate } from '@link-loom/devkit';

import sectionGenerator from '../section/index.js';
import { LANDING_FILES, addCopy, readRequired, requireLanding, within } from '../shared/project.js';
import { LOCALE_META, fieldFor, localeTemplateData, projectLocales } from '../shared/locales.js';
import { camelCase, pascalCase, quote } from '../shared/source.js';

const here = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const template = (file) => fs.readFileSync(here(`./files/${file}`), 'utf8');

const labelSource = (label, locales) => localeTemplateData(locales).labelOf(label, quote);

const navEntry = ({ id, label, path }, locales) =>
  `{ id: ${quote(id)}, label: ${labelSource(label, locales)}, path: ${quote(path)} }`;

/** Registers the page where `--nav` says: the header menu, a footer column, or nowhere. */
const linkPage = (files, nav, entry, before, locales) => {
  if (nav === 'none') {
    return;
  }

  const source = readRequired(files, LANDING_FILES.nav);
  const column = nav.startsWith('footer:') ? nav.slice('footer:'.length) : null;
  files.overwrite(
    LANDING_FILES.nav,
    column
      ? appendToArray(source, {
          name: 'FOOTER_COLUMNS',
          path: [column, 'links'],
          element: navEntry(entry, locales),
          id: entry.id,
          file: LANDING_FILES.nav,
        })
      : appendToArray(source, {
          name: 'HEADER_NAV',
          element: navEntry(entry, locales),
          id: entry.id,
          before,
          file: LANDING_FILES.nav,
        }),
  );
};

/**
 * `add page`: a page in every language of the site. The route files (one per language) render one view; the view starts with a page hero and
 * ends with a quiet call to action, and lists its sections in sections.ts.
 */
export default async function pageGenerator(tree, options, context = {}) {
  requireLanding(context.project, 'page');
  const files = within(tree, context.directory);
  const id = options.id || options.path.slice(1).replace(/\//g, '-');
  const key = camelCase(id);
  const name = pascalCase(id);
  const viewDir = LANDING_FILES.view(id);
  const locales = projectLocales(context.project);
  const routes = Object.fromEntries(locales.map((locale) => [locale, `src/pages/${locale}${options.path}.astro`]));

  const taken = [viewDir, ...Object.values(routes)].find((file) => files.exists(file));
  if (taken) {
    throw new LoomError(ERROR_CODES.targetExists, `${taken} already exists`, { path: taken });
  }

  const inLocales = (valueOf) => Object.fromEntries(locales.map((locale) => [locale, valueOf(locale)]));
  const title = inLocales((locale) => options[fieldFor('title', locale)] || options.titleEn);
  const description = inLocales(
    (locale) =>
      options[fieldFor('description', locale)] ||
      options.descriptionEn ||
      context.project.site?.description?.[locale] ||
      '',
  );
  const headline = inLocales((locale) => options[fieldFor('headline', locale)] || options.headlineEn || title[locale]);
  const data = { id, key, name, path: options.path, title: title.en, quote, ...localeTemplateData(locales) };

  files.create(`${viewDir}/${name}Page.astro`, renderTemplate(template('View.astro.ejs'), data));
  files.create(LANDING_FILES.sections(id), renderTemplate(template('sections.ts.ejs'), data));
  for (const locale of locales) {
    files.create(routes[locale], renderTemplate(template('route.astro.ejs'), { ...data, locale }));
  }

  addCopy(
    files,
    inLocales((locale) => ({ [key]: { meta: { title: title[locale], description: description[locale] } } })),
    { owned: [key] },
  );

  files.overwrite(
    LANDING_FILES.pages,
    appendToArray(readRequired(files, LANDING_FILES.pages), {
      name: 'PAGES',
      element: `{ id: ${quote(id)}, path: ${quote(options.path)}, title: ${labelSource(title, locales)} }`,
      id,
      file: LANDING_FILES.pages,
    }),
  );
  linkPage(files, options.nav, { id, label: title, path: options.path }, options.navBefore, locales);

  await sectionGenerator(
    tree,
    {
      page: id,
      kind: 'page-hero',
      id: 'hero',
      ...Object.fromEntries(
        locales.flatMap((locale) => [
          [fieldFor('eyebrow', locale), title[locale]],
          [fieldFor('title', locale), headline[locale]],
          [fieldFor('deck', locale), description[locale]],
        ]),
      ),
    },
    context,
  );
  await sectionGenerator(tree, { page: id, kind: 'page-cta', id: 'page-cta' }, context);

  return {
    warnings: locales
      .filter((locale) => locale !== 'en' && !options[fieldFor('title', locale)])
      .map(
        (locale) =>
          `${LOCALE_META[locale].englishName} copy fell back to English; pass --title-${locale} and --description-${locale}`,
      ),
    project: { page: { id, path: options.path, view: viewDir, routes: Object.values(routes) } },
    next: [`npx link-loom add section --page ${id} --kind cards --id <id>`],
  };
}
