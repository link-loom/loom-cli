import { ERROR_CODES, LoomError } from '@link-loom/devkit';

import { requireLanding, within } from '../shared/project.js';
import { LOCALE_META, fieldFor, projectLocales } from '../shared/locales.js';

const POSTS_DIR = 'src/content/blog';

const yamlString = (value) => JSON.stringify(String(value));

const frontmatter = (fields) =>
  `---\n${Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(
      ([key, value]) =>
        `${key}: ${Array.isArray(value) ? `[${value.map(yamlString).join(', ')}]` : typeof value === 'string' ? yamlString(value) : value}`,
    )
    .join('\n')}\n---\n`;

const PLACEHOLDER = {
  en: (title) =>
    `${title}.\n\n## Why it matters\n\nWrite the post here: one idea per section, short paragraphs, concrete examples.\n`,
  es: (title) =>
    `${title}.\n\n## Por qué importa\n\nEscribe aquí la publicación: una idea por sección, párrafos cortos, ejemplos concretos.\n`,
  zh: (title) => `${title}\n\n## 为什么重要\n\n在这里撰写文章：每节讲清一个观点，段落简短，多用具体示例。\n`,
};

/** `add blog-post`: the same post in every language of the site, parallel by base_slug. */
export default async function blogPostGenerator(tree, options, context = {}) {
  requireLanding(context.project, 'blog-post');
  if (!context.project.layers?.includes('blog')) {
    throw new LoomError(ERROR_CODES.notAvailable, 'This landing has no blog layer');
  }

  const categories = (context.project.blog?.categories || []).map((category) => category.id);
  const category = options.category || categories[0];
  if (!categories.includes(category)) {
    throw new LoomError(ERROR_CODES.validation, `Unknown category "${category}"`, {
      problems: [{ field: 'category', message: `one of ${categories.join(', ')}` }],
    });
  }

  const files = within(tree, context.directory);
  const locales = projectLocales(context.project);
  const inLocales = (valueOf) => Object.fromEntries(locales.map((locale) => [locale, valueOf(locale)]));
  const paths = inLocales((locale) => `${POSTS_DIR}/${options.slug}${LOCALE_META[locale].suffix}.md`);
  const taken = locales.find((locale) => files.exists(paths[locale]));
  if (taken && !options.replace) {
    throw new LoomError(ERROR_CODES.targetExists, `${paths[taken]} already exists`, {
      path: paths[taken],
      next: ['Pass --replace --yes to write it again'],
    });
  }

  const siteDescription = context.project.site?.description || {};
  const text = {
    title: inLocales((locale) => options[fieldFor('title', locale)] || options.titleEn),
    description: inLocales(
      (locale) => options[fieldFor('description', locale)] || options.descriptionEn || siteDescription[locale] || '',
    ),
  };
  const pubDate = options.pubDate || new Date().toISOString().slice(0, 10);

  for (const locale of locales) {
    const body = options[fieldFor('body', locale)] || options.bodyEn || PLACEHOLDER[locale](text.title[locale]);
    const content = `${frontmatter({
      title: text.title[locale],
      description: text.description[locale],
      pub_date: pubDate,
      category,
      author: options.author || context.project.name,
      cover_image: options.coverImage,
      is_draft: options.draft,
      tags: options.tags,
      locale,
      base_slug: options.slug,
    })}\n${body.trim()}\n`;
    // Called on `files` itself: at the project root it is the VirtualTree, whose methods need their `this`.
    if (files.exists(paths[locale])) {
      files.overwrite(paths[locale], content);
      continue;
    }

    files.create(paths[locale], content);
  }

  return {
    warnings: locales
      .filter((locale) => locale !== 'en' && !options[fieldFor('title', locale)])
      .map(
        (locale) =>
          `${LOCALE_META[locale].englishName} copy fell back to English; pass --title-${locale}, --description-${locale} and --body-${locale}`,
      ),
    project: { post: { slug: options.slug, paths: Object.values(paths), url: `/en/blog/${options.slug}` } },
    next: [],
  };
}
