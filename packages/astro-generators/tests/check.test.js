import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  VirtualTree,
  applyTree,
  createCheckProject,
  loadCollection,
  readGeneratorSchema,
  runChecks,
  validateOptions,
} from '@link-loom/devkit';

import { RULES } from '../src/check/index.js';
import { inventoryOf } from '../src/inventory.js';
import landingGenerator from '../src/generators/landing/index.js';

const COLLECTION_DIR = fileURLToPath(new URL('..', import.meta.url));
const schema = readGeneratorSchema(loadCollection(COLLECTION_DIR).generators.landing);

let template;
let chineseTemplate;

/** A fresh copy of a generated landing on disk, and a way to check it. */
const freshSite = (source = template) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-landing-check-'));
  fs.cpSync(source, root, { recursive: true });
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  const project = () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'loom.json'), 'utf8'));
    return createCheckProject({ root, manifest });
  };
  const check = (only = []) => runChecks({ rules: RULES, project: project(), only });
  return { root, write, check, project };
};

const problemsOf = (report, id) => report.checks.find((entry) => entry.id === id).problems;

beforeAll(async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-landing-template-'));
  const tree = new VirtualTree({ root: cwd });
  await landingGenerator(
    tree,
    validateOptions(schema, {
      name: 'Acme',
      description: 'The operations center for your business.',
      descriptionEs: 'El centro de operaciones de tu negocio.',
    }),
  );
  applyTree(tree);
  template = path.join(cwd, 'acme');

  const chineseCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'loom-landing-template-zh-'));
  const chineseTree = new VirtualTree({ root: chineseCwd });
  await landingGenerator(
    chineseTree,
    validateOptions(schema, {
      name: 'Acme',
      description: 'The operations center for your business.',
      descriptionEs: 'El centro de operaciones de tu negocio.',
      descriptionZh: '你的业务运营中心。',
      locales: ['en', 'es', 'zh'],
    }),
  );
  applyTree(chineseTree);
  chineseTemplate = path.join(chineseCwd, 'acme');
});

describe('landing check rules', () => {
  it('pass on a landing just created', () => {
    const report = freshSite().check();

    expect(report.checks.filter((entry) => !entry.ok)).toEqual([]);
    expect(report.checks.map((entry) => entry.id)).toEqual(RULES.map((rule) => rule.id));
  });

  it('structure, mirrored-pages and links: a stray file, a page without its twin, a link without a page', () => {
    const site = freshSite();
    site.write('src/components/Card.astro', '<div />\n');
    site.write('src/pages/en/pricing.astro', '---\n---\n<div />\n');
    const nav = path.join(site.root, 'src/data/nav.ts');
    fs.writeFileSync(nav, fs.readFileSync(nav, 'utf8').replace("path: '/contact' }", "path: '/missing' }"));
    const report = site.check(['structure', 'mirrored-pages', 'links']);

    expect(problemsOf(report, 'structure').map((problem) => problem.file)).toEqual(['src/components/Card.astro']);
    expect(problemsOf(report, 'mirrored-pages').map((problem) => problem.file)).toEqual(['src/pages/en/pricing.astro']);
    expect(problemsOf(report, 'links')[0].message).toBe('No page serves /missing');
  });

  it('structure: component areas and content collections declared in loom.json, data and endpoints of a docs site', () => {
    const site = freshSite();
    const manifestFile = path.join(site.root, 'loom.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    fs.writeFileSync(
      manifestFile,
      JSON.stringify({ ...manifest, check: { componentAreas: ['docs', 'reference'], contentCollections: ['docs'] } }),
    );
    site.write('src/components/docs/DocsHeader.astro', '<div />\n');
    site.write('src/components/reference/FieldTable.astro', '<div />\n');
    site.write('src/components/mdx/Callout.astro', '<div />\n');
    site.write('src/content.config.ts', 'export const collections = {};\n');
    site.write('src/content/docs/en/workflows.mdx', '# Workflows\n');
    site.write('src/content/notes/en/draft.mdx', '# Draft\n');
    site.write('src/data/generated/nodes.json', '{}\n');
    site.write('src/pages/catalog/manifest.json.ts', 'export const GET = () => new Response();\n');
    site.write('src/pages/en/[...slug].md.ts', 'export const GET = () => new Response();\n');
    const report = site.check(['structure']);

    expect(
      problemsOf(report, 'structure')
        .map((problem) => problem.file)
        .sort(),
    ).toEqual(['src/components/mdx/Callout.astro', 'src/content/notes/en/draft.mdx']);
  });

  it('sections: a section the page does not list', () => {
    const site = freshSite();
    site.write('src/views/home/sections/Orphan.astro', '<section />\n');

    expect(problemsOf(site.check(['sections']), 'sections')).toEqual([
      expect.objectContaining({ file: 'src/views/home/sections/Orphan.astro' }),
    ]);
  });

  it('copy, copy-parity, color-tokens and images: what a component must not carry', () => {
    const site = freshSite();
    site.write(
      'src/components/ui/Banner.astro',
      '---\nconst t = { title: "x" };\n---\n<section class="b"><h2>Welcome back</h2><p>{t.title}</p><img src="/x.png" /></section>\n<style>\n  .b { color: #ff0000; background: var(--site-white); }\n</style>\n',
    );
    const es = path.join(site.root, 'src/data/copy/es.ts');
    fs.writeFileSync(
      es,
      fs.readFileSync(es, 'utf8').replace('export const COPY = {', "export const COPY = {\n  soloEnEspanol: 'Hola',"),
    );
    const report = site.check(['copy', 'copy-parity', 'color-tokens', 'images']);

    expect(problemsOf(report, 'copy').map((problem) => problem.message)).toEqual([
      expect.stringContaining('Welcome back'),
    ]);
    expect(problemsOf(report, 'copy-parity')).toEqual([
      { file: 'src/data/copy/en.ts', message: 'Missing "soloEnEspanol", which es.ts has' },
    ]);
    expect(problemsOf(report, 'color-tokens')).toEqual([
      expect.objectContaining({ message: expect.stringContaining('#ff0000') }),
    ]);
    expect(problemsOf(report, 'images')).toHaveLength(1);
    expect(report.ok).toBe(false);
  });
});

describe('landing check rules in a site with Chinese', () => {
  it('pass on a landing just created with en, es and zh', () => {
    const report = freshSite(chineseTemplate).check();

    expect(report.checks.filter((entry) => !entry.ok)).toEqual([]);
  });

  it('mirrored-pages, copy-parity, structure and copy cover zh', () => {
    const site = freshSite(chineseTemplate);
    site.write('src/pages/en/pricing.astro', '---\n---\n<div />\n');
    site.write('src/pages/es/pricing.astro', '---\n---\n<div />\n');
    site.write('src/content/blog/hello.zh.md', '---\ntitle: "x"\n---\n');
    site.write('src/content/blog/hello.fr.md', '---\ntitle: "x"\n---\n');
    site.write('src/components/ui/Banner.astro', '<section><h2>欢迎回来</h2></section>\n');
    const en = path.join(site.root, 'src/data/copy/en.ts');
    fs.writeFileSync(
      en,
      fs.readFileSync(en, 'utf8').replace('export const COPY = {', "export const COPY = {\n  onlyEnglish: 'Hi',"),
    );
    const report = site.check(['mirrored-pages', 'copy-parity', 'structure', 'copy']);

    expect(problemsOf(report, 'mirrored-pages')).toEqual([
      expect.objectContaining({
        file: 'src/pages/en/pricing.astro',
        message: expect.stringContaining('Has no zh twin (src/pages/zh/pricing.astro)'),
      }),
      expect.objectContaining({ file: 'src/pages/es/pricing.astro', message: expect.stringContaining('no zh twin') }),
    ]);
    expect(problemsOf(report, 'copy-parity')).toEqual([
      { file: 'src/data/copy/es.ts', message: 'Missing "onlyEnglish", which en.ts has' },
      { file: 'src/data/copy/zh.ts', message: 'Missing "onlyEnglish", which en.ts has' },
    ]);
    expect(problemsOf(report, 'structure').map((problem) => problem.file)).toEqual(['src/content/blog/hello.fr.md']);
    expect(problemsOf(report, 'copy').map((problem) => problem.message)).toEqual([expect.stringContaining('欢迎回来')]);
  });
});

describe('landing inventory', () => {
  it('lists the pages with their sections, the navigation and the posts', () => {
    const inventory = inventoryOf(freshSite().project());

    expect(inventory).toMatchObject({ type: 'landing', name: 'Acme', layers: ['base', 'blog', 'search', 'editor'] });
    expect(inventory.pages).toEqual(
      expect.arrayContaining([
        { path: '/', view: 'home', sections: ['hero', 'final-cta'] },
        { path: '/contact' },
        { path: '/legal/privacy' },
      ]),
    );
    expect(inventory.headerNav).toEqual([
      { id: 'blog', path: '/blog' },
      { id: 'contact', path: '/contact' },
    ]);
    expect(inventory.footerColumns).toEqual([
      { id: 'company', links: ['blog', 'contact'] },
      { id: 'legal', links: ['privacy', 'terms'] },
    ]);
    expect(inventory.posts).toEqual([]);
    expect(inventory.categories).toEqual(['product', 'guides', 'company']);
  });
});
