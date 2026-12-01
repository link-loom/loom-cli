import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VirtualTree, importGenerator, loadCollection, readGeneratorSchema, validateOptions } from '@link-loom/devkit';

import landingGenerator, { parseCategories } from '../src/generators/landing/index.js';
import { splitAccent } from '../src/generators/section/index.js';

const COLLECTION_DIR = fileURLToPath(new URL('..', import.meta.url));
const collection = loadCollection(COLLECTION_DIR);
const SITE = {
  name: 'Acme',
  domain: 'acme.com',
  description: 'The operations center for your business.',
  descriptionEs: 'El centro de operaciones de tu negocio.',
};

/** A landing in a virtual tree, and `add(generator, input)` to run a generator of the collection on it. */
const createSite = async (input = {}) => {
  const tree = new VirtualTree({ root: fs.mkdtempSync(path.join(os.tmpdir(), 'loom-landing-')) });
  const options = validateOptions(readGeneratorSchema(collection.generators.landing), { ...SITE, ...input });
  const outcome = await landingGenerator(tree, options);
  const { directory } = outcome.project;
  const read = (file) => tree.read(`${directory}/${file}`, 'utf8');
  const exists = (file) => tree.exists(`${directory}/${file}`);
  const add = async (id, generatorInput) => {
    const generator = collection.generators[id];
    const generate = await importGenerator(generator);
    return generate(tree, validateOptions(readGeneratorSchema(generator), generatorInput), {
      project: JSON.parse(read('loom.json')),
      directory,
    });
  };
  const created = () => tree.plan().create.map((entry) => entry.path.slice(directory.length + 1));
  return { tree, outcome, read, exists, add, created };
};

describe('landing generator', () => {
  it('creates the frame, the home, contact and legal pages in both languages, and every layer by default', async () => {
    const site = await createSite();

    expect(site.outcome.project).toMatchObject({ directory: 'acme', kind: 'landing', url: 'https://acme.com' });
    expect(site.outcome.project.layers).toEqual(['base', 'blog', 'search', 'editor']);
    expect(site.created()).toEqual(
      expect.arrayContaining([
        'package.json',
        'loom.json',
        'AGENTS.md',
        'CLAUDE.md',
        '.mcp.json',
        'astro.config.mjs',
        'images.manifest.json',
        'public/_redirects',
        'public/brand/og-default-en.jpg',
        'public/brand/og-default-es.jpg',
        'public/brand/favicon.svg',
        'src/data/site.ts',
        'src/data/copy/en.ts',
        'src/data/copy/es.ts',
        'src/views/home/HomePage.astro',
        'src/views/home/sections/Hero.astro',
        'src/views/home/sections/FinalCta.astro',
        'src/pages/en/index.astro',
        'src/pages/es/legal/privacy.astro',
        'src/pages/es/blog/[slug].astro',
        'src/pages/en/search.astro',
        'src/content/blog/.gitkeep',
        '.claude/skills/loom-landing/SKILL.md',
      ]),
    );
    expect(site.created().some((file) => /\.ejs$/.test(file))).toBe(false);
    expect(site.read('src/data/site.ts')).toContain("url: 'https://acme.com',");
    expect(site.read('src/data/copy/es.ts')).toContain("deck: 'El centro de operaciones de tu negocio.',");
    expect(site.read('src/views/home/sections.ts')).toContain(
      "  { id: 'hero', component: Hero },\n  { id: 'final-cta', component: FinalCta },",
    );
    expect(site.outcome.warnings).toEqual([]);
  });

  it('leaves out what a layer brings when the layer is off', async () => {
    const site = await createSite({ blog: false, editor: false, search: false });
    const packageJson = JSON.parse(site.read('package.json'));

    expect(site.created().some((file) => file.includes('/blog') || file.includes('search'))).toBe(false);
    expect(site.read('src/components/layout/Header.astro')).not.toContain('import SearchTrigger');
    expect(site.read('src/data/nav.ts')).not.toContain("path: '/blog'");
    expect(site.read('astro.config.mjs')).not.toContain('pagefind');
    expect(packageJson.dependencies).not.toHaveProperty('react');
    expect(site.read('src/data/copy/en.ts')).not.toMatch(/^ {2}(blog|search): \{/m);
  });

  it('refuses the editor without the blog, and warns when the Spanish description is missing', async () => {
    await expect(createSite({ blog: false })).rejects.toMatchObject({ code: 'E_VALIDATION' });
    const englishOnly = await createSite({ descriptionEs: undefined });

    expect(englishOnly.outcome.warnings).toEqual([expect.stringContaining('--description-es')]);
  });
});

describe('add section', () => {
  it('writes the section, its copy in both languages, and lists it before the closing call to action', async () => {
    const site = await createSite();
    await site.add('section', {
      page: 'home',
      kind: 'cards',
      id: 'governance',
      tone: 'dark',
      titleEn: 'Attributable, reconstructible, auditable.',
      titleEs: 'Atribuible, reconstruible, auditable.',
      itemsEn: ['Who|Every action has an author.', 'Why|Every decision keeps its reason.'],
      itemsEs: ['Quién|Cada acción tiene autor.', 'Por qué|Cada decisión guarda su razón.'],
      icons: ['verified-user', 'visibility'],
    });

    expect(site.read('src/views/home/sections/Governance.astro')).toContain('getCopy(locale).home.governance');
    expect(site.read('src/views/home/sections/Governance.astro')).toContain("icon: 'ic:baseline-verified-user'");
    expect(site.read('src/data/copy/es.ts')).toContain("title: 'Quién',");
    expect(site.read('src/views/home/sections.ts')).toContain(
      "  { id: 'governance', component: Governance },\n  { id: 'final-cta', component: FinalCta },",
    );
    await expect(site.add('section', { page: 'home', kind: 'cards', id: 'governance' })).rejects.toMatchObject({
      code: 'E_TARGET_EXISTS',
    });
  });

  it('refuses a page that does not exist and items that are not Title|Body', async () => {
    const site = await createSite();

    await expect(site.add('section', { page: 'pricing', kind: 'faq' })).rejects.toMatchObject({ code: 'E_EDIT_SHAPE' });
    await expect(
      site.add('section', { page: 'home', kind: 'split', id: 'story', itemsEn: ['No separator here'] }),
    ).rejects.toMatchObject({ code: 'E_VALIDATION' });
  });

  it('splits a title on its *highlighted* words, or highlights the last word', () => {
    expect(splitAccent('The operations center your *whole business* runs on.')).toEqual({
      titleLead: 'The operations center your ',
      titleAccent: 'whole business',
      titleTail: ' runs on.',
    });
    expect(splitAccent('Start running today.')).toEqual({
      titleLead: 'Start running ',
      titleAccent: 'today',
      titleTail: '.',
    });
  });
});

describe('add page, blog-post and copy', () => {
  it('adds a page in both languages, its breadcrumb title and its footer link', async () => {
    const site = await createSite();
    const outcome = await site.add('page', {
      path: '/company',
      titleEn: 'Company',
      titleEs: 'Compañía',
      nav: 'footer:company',
    });

    expect(outcome.project.page.routes).toEqual(['src/pages/en/company.astro', 'src/pages/es/company.astro']);
    expect(site.read('src/pages/es/company.astro')).toContain('<CompanyPage locale="es" />');
    expect(site.read('src/views/company/sections.ts')).toContain(
      "{ id: 'hero', component: Hero },\n  { id: 'page-cta', component: PageCta },",
    );
    expect(site.read('src/data/pages.ts')).toContain(
      "{ id: 'company', path: '/company', title: { en: 'Company', es: 'Compañía' } }",
    );
    expect(site.read('src/data/nav.ts')).toMatch(
      /id: 'company',\n {4}title: [^\n]+\n {4}links: \[[\s\S]*\{ id: 'company', label: \{ en: 'Company', es: 'Compañía' \}, path: '\/company' \},/,
    );
    await expect(site.add('page', { path: '/company', titleEn: 'Again' })).rejects.toMatchObject({
      code: 'E_TARGET_EXISTS',
    });
    await expect(site.add('page', { path: '/about', titleEn: 'About', nav: 'footer:missing' })).rejects.toMatchObject({
      code: 'E_EDIT_SHAPE',
    });
  });

  it('writes a post in English and Spanish, and rewrites copy only with --replace', async () => {
    const site = await createSite();
    await site.add('blog-post', {
      slug: 'why-one-board',
      titleEn: 'Why one board',
      titleEs: 'Por qué un tablero',
      category: 'guides',
      tags: ['ops'],
    });
    await site.add('copy', { key: 'home.hero.deck', en: 'New deck.', es: 'Nueva bajada.', replace: true });

    expect(site.read('src/content/blog/why-one-board.es.md')).toContain('title: "Por qué un tablero"\n');
    expect(site.read('src/content/blog/why-one-board.md')).toContain('base_slug: "why-one-board"');
    expect(site.read('src/data/copy/es.ts')).toContain("deck: 'Nueva bajada.',");
    await expect(site.add('blog-post', { slug: 'x', titleEn: 'X', category: 'nope' })).rejects.toMatchObject({
      code: 'E_VALIDATION',
    });
    await expect(site.add('copy', { key: 'home.hero.deck', en: 'a', es: 'b' })).rejects.toMatchObject({
      code: 'E_TARGET_EXISTS',
    });
  });
});

describe('brand', () => {
  it('rewrites the brand and accent tokens, the theme colour and the files made from them', async () => {
    const site = await createSite();
    const outcome = await site.add('brand', { action: 'colors', primaryColor: '#1f4e79', accentColor: '#2fb673' });
    const tokens = site.read('src/styles/_tokens.scss');

    expect(tokens).toContain('  --site-brand: #1f4e79;');
    expect(tokens).toContain('  --site-accent: #2fb673;');
    expect(tokens).toContain('  --site-c-coral: #f0655c;');
    expect(site.read('src/data/site.ts')).toContain("themeColor: '#1f4e79',");
    expect(JSON.parse(site.read('loom.json')).brand.palette).toMatchObject({ brand: '#1f4e79', accent: '#2fb673' });
    expect(outcome.project.brand.artwork).toBe('generated');
  });

  it('asks for the logo file to change the logo', async () => {
    const site = await createSite();

    await expect(site.add('brand', { action: 'logo' })).rejects.toMatchObject({ code: 'E_VALIDATION' });
  });
});

describe('locales', () => {
  const CHINESE = {
    locales: ['en', 'es', 'zh'],
    descriptionZh: '你的业务运营中心。',
  };

  it('keeps English and Spanish by default, in the shapes the landing always had', async () => {
    const site = await createSite();

    expect(JSON.parse(site.read('loom.json')).locales).toEqual(['en', 'es']);
    expect(site.created().some((file) => /(^|\/)zh(\/|\.|$)|-zh\./.test(file))).toBe(false);
    expect(site.read('src/utils/i18n.ts')).toContain("  return locale === 'es' ? 'es_ES' : 'en_US';");
    expect(site.read('src/utils/copy.ts')).toContain("  return locale === 'es' ? COPY_ES : COPY_EN;");
    expect(site.read('src/components/seo/BaseHead.astro')).toContain(
      "const altOgLocale = locale === 'es' ? 'en_US' : 'es_ES';",
    );
    expect(site.read('src/editor/post.ts')).toContain("const SPANISH_SUFFIX = '.es';");
    expect(site.read('src/data/site.ts')).not.toContain('Noto+Sans+SC');
    expect(site.read('src/styles/_tokens.scss')).not.toContain('PingFang SC');
    expect(site.read('src/data/copy/en.ts')).toContain(
      ' * Every text of the site in English. es.ts has exactly the same keys; `link-loom check` verifies it.',
    );
  });

  it('adds Simplified Chinese: pages, dictionary, i18n, sitemap, fonts and share image', async () => {
    const site = await createSite(CHINESE);
    const created = site.created();

    expect(site.outcome.warnings).toEqual([]);
    expect(JSON.parse(site.read('loom.json'))).toMatchObject({
      locales: ['en', 'es', 'zh'],
      site: { description: { zh: '你的业务运营中心。' } },
      conventions: { posts: 'src/content/blog/<slug>.md, <slug>.es.md and <slug>.zh.md' },
    });
    for (const page of ['index', 'contact', 'legal/privacy', 'legal/terms', 'blog/index', 'blog/[slug]', 'search']) {
      expect(created).toEqual(expect.arrayContaining([`src/pages/en/${page}.astro`, `src/pages/zh/${page}.astro`]));
    }
    expect(created).toEqual(expect.arrayContaining(['src/data/copy/zh.ts', 'public/brand/og-default-zh.jpg']));
    expect(site.read('src/pages/zh/index.astro')).toContain('<HomePage locale="zh" />');
    expect(site.read('src/pages/zh/legal/terms.astro')).toContain(
      "alternateLocales={{ en: '/en/legal/terms', es: '/es/legal/terms', zh: '/zh/legal/terms' }}",
    );
    expect(site.read('src/data/copy/zh.ts')).toContain("deck: '你的业务运营中心。',");
    expect(site.read('src/data/copy/zh.ts')).toContain("primaryCta: '立即开始',");
    expect(site.read('src/data/copy/en.ts')).toMatch(
      /langSwitcher: \{\n {4}label: 'Change language',\n {4}en: 'EN',\n {4}es: 'ES',\n {4}zh: '中文',/,
    );
    expect(site.read('astro.config.mjs')).toContain("locales: ['en', 'es', 'zh'],");
    expect(site.read('astro.config.mjs')).toContain("locales: { en: 'en-US', es: 'es-ES', zh: 'zh-CN' }");
    expect(site.read('astro.config.mjs')).toContain('!/\\/(en|es|zh)\\/search\\/?$/.test(page)');
    expect(site.read('src/data/site.ts')).toContain("export type Locale = 'en' | 'es' | 'zh';");
    expect(site.read('src/data/site.ts')).toContain('family=Noto+Sans+SC:wght@400;500;700');
    expect(site.read('src/styles/_tokens.scss')).toContain(
      "--site-font-sans: 'Roboto', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui,",
    );
    expect(site.read('src/utils/i18n.ts')).toContain(
      "  return locale === 'es' ? 'es' : locale === 'zh' ? 'zh-CN' : 'en';",
    );
    expect(site.read('src/components/seo/BaseHead.astro')).toContain(
      'const altOgLocales = SITE.locales.filter((other) => other !== locale).map(ogLocale);',
    );
    expect(site.read('src/content/config.ts')).toContain("locale: z.enum(['en', 'es', 'zh']).default('en'),");
    expect(site.read('src/data/blog.ts')).toContain("guides: { en: 'Guides', es: 'Guías', zh: '指南' },");
    expect(site.read('src/editor/post.ts')).toContain("{ en: '', es: '.es', zh: '.zh' }");
    expect(site.read('src/components/search/SearchPage.tsx')).toContain("type Locale = 'en' | 'es' | 'zh';");
  });

  it('warns when the Chinese description is missing, and refuses locales without English or the default', async () => {
    const site = await createSite({ locales: ['en', 'es', 'zh'] });

    expect(site.outcome.warnings).toEqual([expect.stringContaining('--description-zh')]);
    await expect(createSite({ locales: ['es', 'zh'] })).rejects.toMatchObject({ code: 'E_VALIDATION' });
    await expect(createSite({ locales: ['en', 'es'], defaultLocale: 'zh' })).rejects.toMatchObject({
      code: 'E_VALIDATION',
    });
  });

  it('runs add page, section, blog-post and copy in every language of a Chinese site', async () => {
    const site = await createSite(CHINESE);
    const page = await site.add('page', {
      path: '/pricing',
      titleEn: 'Pricing',
      titleEs: 'Precios',
      titleZh: '价格',
      nav: 'header',
    });
    await site.add('section', {
      page: 'pricing',
      kind: 'faq',
      itemsEn: ['Is there a trial?|Yes, 14 days.'],
      itemsZh: ['可以试用吗？|可以，免费试用 14 天。'],
      titleEn: 'Questions',
      titleEs: 'Preguntas',
      titleZh: '问题',
    });
    const post = await site.add('blog-post', { slug: 'why-one-board', titleEn: 'Why one board' });

    expect(page.project.page.routes).toEqual([
      'src/pages/en/pricing.astro',
      'src/pages/es/pricing.astro',
      'src/pages/zh/pricing.astro',
    ]);
    expect(site.read('src/data/nav.ts')).toContain(
      "{ id: 'pricing', label: { en: 'Pricing', es: 'Precios', zh: '价格' }, path: '/pricing' }",
    );
    expect(site.read('src/views/pricing/PricingPage.astro')).toContain(
      "alternateLocales={{ en: '/en/pricing', es: '/es/pricing', zh: '/zh/pricing' }}",
    );
    expect(site.read('src/data/copy/zh.ts')).toContain("q: '可以试用吗？',");
    expect(site.read('src/data/copy/es.ts')).toContain("q: 'Is there a trial?',");
    expect(post.warnings).toEqual([expect.stringContaining('--title-es'), expect.stringContaining('--title-zh')]);
    expect(site.read('src/content/blog/why-one-board.zh.md')).toContain('locale: "zh"');
    await expect(site.add('copy', { key: 'home.hero.deck', en: 'a', es: 'b', replace: true })).rejects.toMatchObject({
      code: 'E_VALIDATION',
    });
    await site.add('copy', { key: 'home.hero.deck', en: 'a', es: 'b', zh: '丙', replace: true });
    expect(site.read('src/data/copy/zh.ts')).toContain("deck: '丙',");
  });

  it('accepts a Chinese category label and falls back to English without one', () => {
    expect(parseCategories(['guides=Guides|Guías|指南', 'news=News|Noticias'], ['en', 'es', 'zh'])).toEqual([
      { id: 'guides', label: { en: 'Guides', es: 'Guías', zh: '指南' } },
      { id: 'news', label: { en: 'News', es: 'Noticias', zh: 'News' } },
    ]);
    expect(parseCategories(['guides=Guides|Guías|指南'])).toEqual([
      { id: 'guides', label: { en: 'Guides', es: 'Guías' } },
    ]);
  });

  it('keeps working on a landing whose loom.json has no locales', async () => {
    const site = await createSite();
    const manifest = JSON.parse(site.read('loom.json'));
    delete manifest.locales;
    const generator = collection.generators.page;
    const generate = await importGenerator(generator);
    const outcome = await generate(
      site.tree,
      validateOptions(readGeneratorSchema(generator), { path: '/about', titleEn: 'About', titleEs: 'Acerca' }),
      { project: manifest, directory: 'acme' },
    );

    expect(outcome.project.page.routes).toEqual(['src/pages/en/about.astro', 'src/pages/es/about.astro']);
  });
});
