import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ERROR_CODES,
  LoomError,
  OG_WIDTH,
  brandAssets,
  composePackageJson,
  ogSvg,
  readInputFile,
  renderDirectory,
  resolveBrand,
  resolveTargetDirectory,
  sha256,
  skillFiles,
  stringifyJson,
  svgToJpeg,
} from '@link-loom/devkit';

import sectionGenerator from '../section/index.js';
import { copyModule, fillTokens, mergeCopy, quote, slugify } from '../shared/source.js';
import { LANDING_FILES } from '../shared/project.js';
import {
  LOCALE_META,
  fieldFor,
  listJoin,
  localeTemplateData,
  resolveLocales,
  shareTaglineLocale,
} from '../shared/locales.js';
import { CJK_FALLBACKS, fontsHref, landingPalette } from './compose/palette.js';

const here = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const LAYERS_DIR = here('./layers/');
const SKILL_NAME = 'loom-landing';
const SKILL_DIR = here(`../../../skills/${SKILL_NAME}/`);
const AGENT_SKILL_DIRS = Object.freeze([`.claude/skills/${SKILL_NAME}`, `.agent/skills/${SKILL_NAME}`]);
const STACK = readJson(here('../../stack.json'));
const COLLECTION_VERSION = readJson(here('../../../package.json')).version;

export const LAYER_IDS = Object.freeze({ base: 'base', blog: 'blog', search: 'search', editor: 'editor' });

const activeLayerIds = (options) =>
  [
    LAYER_IDS.base,
    options.blog && LAYER_IDS.blog,
    options.search && LAYER_IDS.search,
    options.editor && LAYER_IDS.editor,
  ].filter(Boolean);

const loadLayer = (id) => {
  const dir = path.join(LAYERS_DIR, id);
  const copyFile = path.join(dir, 'copy.json');
  return {
    ...readJson(path.join(dir, 'layer.json')),
    filesDir: path.join(dir, 'files'),
    // Files rendered once per language, with `locale` in the data: src/pages/__locale__/… is one page per language.
    localeFilesDir: path.join(dir, 'locale-files'),
    copy: fs.existsSync(copyFile) ? readJson(copyFile) : {},
  };
};

const firstSentence = (text) =>
  (/^[^.!?。！？]+[.!?。！？]?/.exec(text)?.[0] || text).trim().replace(/[.!?。！？]$/, '');

/**
 * `id=English|Spanish|Chinese` → `{ id, label: { en, es, zh } }`, only the site's languages; a label left out (the
 * Chinese one, usually) falls back to the English one.
 */
export const parseCategories = (entries, locales = ['en', 'es']) =>
  entries.map((entry) => {
    const [id, labels] = entry.split('=');
    const [en, es = en, zh = en] = labels.split('|').map((text) => text.trim());
    const given = { en, es, zh };
    return { id: id.trim(), label: Object.fromEntries(locales.map((locale) => [locale, given[locale]])) };
  });

/** A label of the starting navigation in the site's languages. */
const labelIn = (locales) => (en, es, zh) => {
  const given = { en, es, zh };
  return Object.fromEntries(locales.map((locale) => [locale, given[locale]]));
};

/** The header menu, the footer columns and the page titles a new site starts with. */
const startingNavigation = (layers, locales) => {
  const label = labelIn(locales);
  const blog = { id: 'blog', label: label('Blog', 'Blog', '博客'), path: '/blog' };
  const contact = { id: 'contact', label: label('Contact', 'Contacto', '联系我们'), path: '/contact' };
  return {
    headerNav: [...(layers.blog ? [blog] : []), contact],
    footerColumns: [
      { id: 'company', title: label('Company', 'Compañía', '公司'), links: [...(layers.blog ? [blog] : []), contact] },
      {
        id: 'legal',
        title: label('Legal', 'Legal', '法律信息'),
        links: [
          { id: 'privacy', label: label('Privacy', 'Privacidad', '隐私政策'), path: '/legal/privacy' },
          { id: 'terms', label: label('Terms', 'Términos', '服务条款'), path: '/legal/terms' },
        ],
      },
    ],
    pages: [
      { id: 'contact', path: '/contact', title: label('Contact', 'Contacto', '联系我们') },
      { id: 'privacy', path: '/legal/privacy', title: label('Privacy', 'Privacidad', '隐私政策') },
      { id: 'terms', path: '/legal/terms', title: label('Terms', 'Términos', '服务条款') },
      ...(layers.blog ? [{ id: 'blog', path: '/blog', title: label('Blog', 'Blog', '博客') }] : []),
      ...(layers.search ? [{ id: 'search', path: '/search', title: label('Search', 'Buscar', '搜索') }] : []),
    ],
  };
};

/** How the conventions of loom.json name the per-language files: `{en,es}`, `<en|es>`, `<slug>.es.md`. */
const postFiles = (locales) =>
  listJoin(
    locales.map((locale) =>
      locale === 'en' ? 'src/content/blog/<slug>.md' : `<slug>${LOCALE_META[locale].suffix}.md`,
    ),
  );

const loomManifest = ({ options, slug, url, layerIds, brand, palette, categories, slogan, description, locales }) => ({
  $schema: 'https://linkloom.io/schemas/loom.json',
  type: 'landing',
  slug,
  name: options.name,
  url,
  // What the generators start new copy from: the site's own words in each of its languages.
  site: { slogan, description },
  defaultLocale: options.defaultLocale,
  locales: [...locales],
  collection: { name: '@link-loom/astro-generators', version: COLLECTION_VERSION },
  layers: layerIds,
  features: ['images'],
  brand: { colors: brand, palette, artwork: options.logo ? 'custom' : 'generated' },
  ...(categories ? { blog: { categories } } : {}),
  skills: {
    [SKILL_NAME]: {
      version: COLLECTION_VERSION,
      files: Object.fromEntries(skillFiles(SKILL_DIR).map(({ file, content }) => [file, sha256(content)])),
    },
  },
  conventions: {
    pages: `src/pages/<${locales.join('|')}>/<path>.astro renders src/views/<page>/<Name>Page.astro`,
    sections: 'src/views/<page>/sections/<Name>.astro, listed in src/views/<page>/sections.ts',
    copy: `src/data/copy/{${locales.join(',')}}.ts, <pageKey>.<sectionKey>.*`,
    navigation: 'src/data/nav.ts (HEADER_NAV, FOOTER_COLUMNS), page titles in src/data/pages.ts',
    posts: postFiles(locales),
  },
});

/** The language switch names every language of the site by its short label (EN, ES, 中文), in every dictionary. */
const withLanguageLabels = (copy, locales) => ({
  ...copy,
  langSwitcher: {
    ...copy.langSwitcher,
    ...Object.fromEntries(locales.map((locale) => [locale, LOCALE_META[locale].short])),
  },
});

/** Share images per language: the name over the brand, with the slogan of that language. */
const shareImages = ({ name, slogan, brand, locales }) =>
  locales.map((locale) => ({
    path: `public/brand/og-default-${locale}.jpg`,
    content: svgToJpeg(ogSvg({ name, tagline: slogan[shareTaglineLocale(locale)], brand }), OG_WIDTH),
  }));

/** The site's words in each language: a language without its own falls back to English, and says so. */
const siteWords = (options, locales) => {
  const description = Object.fromEntries(
    locales.map((locale) => [
      locale,
      (locale !== 'en' && options[fieldFor('description', locale)]) || options.description,
    ]),
  );
  const slogan = Object.fromEntries(
    locales.map((locale) => [
      locale,
      locale === 'en'
        ? options.slogan || firstSentence(options.description)
        : options[fieldFor('slogan', locale)] || options.slogan || firstSentence(description[locale]),
    ]),
  );
  const warnings = locales
    .filter((locale) => locale !== 'en' && !options[fieldFor('description', locale)])
    .map(
      (locale) =>
        `${LOCALE_META[locale].englishName} copy fell back to English for the description; pass --description-${locale} with the ${LOCALE_META[locale].englishName} sentence`,
    );
  return { description, slogan, warnings };
};

/** The home's h1 in each language, when the person wrote one: `{ titleEn, titleEs, … }` for `add section`. */
const heroTitles = (options, locales) =>
  options.heroTitle
    ? Object.fromEntries(
        locales.map((locale) => [
          fieldFor('title', locale),
          locale === 'en' ? options.heroTitle : options[fieldFor('heroTitle', locale)] || options.heroTitle,
        ]),
      )
    : {};

/**
 * `create landing`: the Mi Retail landing frame (header, footer, language, SEO, sticky call to action) in every
 * language of the site (English and Spanish unless `locales` says otherwise), its home hero and closing call to action, contact and legal pages, the brand files and the layers the
 * person chose. The blog starts empty: posts come from `add blog-post`. Everything goes to the virtual tree; nothing touches the disk until the plan is applied.
 */
export default async function landingGenerator(tree, options) {
  const slug = options.slug || slugify(options.name);
  if (!slug) {
    throw new LoomError(ERROR_CODES.validation, 'The name has no letters or digits to build a slug from; pass --slug', {
      problems: [{ field: 'slug', message: 'cannot be derived from the name' }],
    });
  }

  if (options.editor && !options.blog) {
    throw new LoomError(ERROR_CODES.validation, 'The blog editor edits the blog: pass --blog, or --no-editor', {
      problems: [{ field: 'editor', message: 'needs the blog layer' }],
    });
  }

  const locales = resolveLocales(options);
  const directory = resolveTargetDirectory(tree, { directory: options.directory, slug });
  const layerIds = activeLayerIds(options);
  const layers = layerIds.map(loadLayer);
  const flags = {
    blog: layerIds.includes(LAYER_IDS.blog),
    search: layerIds.includes(LAYER_IDS.search),
    editor: layerIds.includes(LAYER_IDS.editor),
  };
  flags.react = flags.search || flags.editor;

  const domain = options.domain || `${slug}.com`;
  const url = `https://${domain}`;
  const { description, slogan, warnings } = siteWords(options, locales);
  const localeData = localeTemplateData(locales);
  const fonts = { display: options.displayFont, body: options.bodyFont, mono: options.monoFont };
  const palette = landingPalette(options);
  const brand = resolveBrand({ mode: 'default', colors: { primary: palette.brand, header: palette.brand } });
  const categories = flags.blog ? parseCategories(options.blogCategories, locales) : null;
  const contact = {
    sales: options.salesEmail || `sales@${domain}`,
    support: options.supportEmail || `support@${domain}`,
    formAction: options.contactFormAction || '',
  };

  const data = {
    name: options.name,
    slug,
    url,
    domain,
    defaultLocale: options.defaultLocale,
    port: options.port,
    legalName: options.legalName || options.name,
    description,
    slogan,
    palette,
    fonts,
    fontsHref: fontsHref(fonts, { cjk: localeData.cjk }),
    // Chinese glyphs come from the system's CJK font (or Noto Sans SC) right after the brand's Latin family.
    cjkFallbacks: localeData.cjk ? `${CJK_FALLBACKS.join(', ')}, ` : '',
    themeColor: palette.brand,
    social: { twitter: options.twitter || '', linkedin: options.linkedin || '' },
    contact,
    parent: { name: options.parentName || '', url: options.parentUrl || '' },
    auth: { signIn: options.signInUrl || '', signUp: options.signUpUrl || '' },
    categories: categories || [],
    layers: flags,
    ...startingNavigation(flags, locales),
    ...localeData,
    quote,
  };

  const files = {
    root: path.join(tree.root, directory),
    exists: (file) => tree.exists(path.posix.join(directory, file)),
    read: (file, encoding) => tree.read(path.posix.join(directory, file), encoding),
    create: (file, content) => tree.create(path.posix.join(directory, file), content),
    overwrite: (file, content) => tree.overwrite(path.posix.join(directory, file), content),
  };

  for (const layer of layers) {
    for (const file of renderDirectory(layer.filesDir, data)) {
      files.create(file.path, file.content);
    }

    if (!fs.existsSync(layer.localeFilesDir)) {
      continue;
    }

    for (const locale of locales) {
      for (const file of renderDirectory(layer.localeFilesDir, { ...data, locale })) {
        files.create(file.path, file.content);
      }
    }
  }

  files.create('package.json', composePackageJson({ slug, description: description.en, layers, stack: STACK }));
  files.create(
    '.env.sample',
    '# Keys for the scripts (image generation). Real values go to .env.local, never committed.\n',
  );
  files.create('.env.local', '');

  const today = new Date().toISOString().slice(0, 10);
  for (const locale of locales) {
    const tokens = {
      name: options.name,
      slogan: slogan[locale],
      description: description[locale],
      supportEmail: contact.support,
      date: today,
    };
    const copy = fillTokens(mergeCopy(...layers.map((layer) => layer.copy[locale])), tokens);
    files.create(LANDING_FILES.copy(locale), copyModule(locale, withLanguageLabels(copy, locales), locales));
  }

  const manifest = loomManifest({
    options,
    slug,
    url,
    layerIds,
    brand,
    palette,
    categories,
    slogan,
    description,
    locales,
  });
  files.create(LANDING_FILES.manifest, stringifyJson(manifest));

  const context = { project: manifest, directory };
  await sectionGenerator(tree, { page: 'home', kind: 'hero', id: 'hero', ...heroTitles(options, locales) }, context);
  await sectionGenerator(tree, { page: 'home', kind: 'final-cta', id: 'final-cta' }, context);
  const artwork = {
    logo: readInputFile(tree.root, options.logo, 'logo'),
    logoDark: readInputFile(tree.root, options.logoDark, 'logoDark'),
    mark: readInputFile(tree.root, options.mark, 'mark'),
  };
  const brandFiles = brandAssets({
    name: options.name,
    description: description.en,
    brand,
    startUrl: `/${options.defaultLocale}/`,
    ...artwork,
  }).filter((file) => !file.path.endsWith('/og-default.jpg'));
  for (const file of [...brandFiles, ...shareImages({ name: options.name, slogan, brand, locales })]) {
    files.create(file.path, file.content);
  }

  for (const skillDir of AGENT_SKILL_DIRS) {
    for (const { file, content } of skillFiles(SKILL_DIR)) {
      files.create(`${skillDir}/${file}`, content);
    }
  }

  return {
    warnings,
    project: { directory, kind: 'landing', slug, url, layers: layerIds, brand },
    next: [...(directory ? [`cd ${directory}`] : []), 'npm run dev', 'npm run verify'],
    installIn: directory,
  };
}
