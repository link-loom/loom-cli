import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import {
  NAMESPACES_MARKER,
  OFFICIAL_APPS_MARKER,
  findNamespace,
  findOfficialApp,
  newNamespacesRegistry,
  removeNamespace,
  removeOfficialApp,
  upsertNamespace,
  upsertOfficialApp,
} from '../src/lib/registry.js';
import { loadRepoPrettier } from '../src/lib/prettier.js';
import { LEGACY_OFFICIAL_APPS, WORKSPACE_ROOT } from './helpers.js';

const STYLE = {
  printWidth: 80,
  tabWidth: 2,
  useTabs: false,
  singleQuote: true,
  trailingComma: 'all',
  bracketSpacing: true,
};

const APPS = [
  { category: 'finance', slug: 'stoneos-billing', header: 'Finance' },
  { category: 'business-core', slug: 'stoneos-marketplace', header: 'Business Core' },
  { category: 'finance', slug: 'stoneos-accounting', header: 'Finance' },
  { category: 'construction', slug: 'stoneos-construction-technical-coordination', header: 'Construction' },
  { category: 'food-beverage', slug: 'stoneos-recipes', header: 'Food & Beverage' },
];

function evaluate(source) {
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports });
  return JSON.parse(JSON.stringify(module.exports));
}

const addAll = (content, apps) =>
  apps.reduce((current, app) => upsertOfficialApp(current, app, STYLE).content, content);
const addNamespaces = (content, slugs) =>
  slugs.reduce((current, slug) => upsertNamespace(current, { slug }, STYLE).content, content);

describe('official-apps registry', () => {
  test('adds a managed block after the hand-written entries, grouped by suite and sorted by route', () => {
    const content = addAll(LEGACY_OFFICIAL_APPS, APPS);

    assert.ok(content.startsWith(LEGACY_OFFICIAL_APPS.split('];')[0]));
    assert.equal(
      content,
      `const sommaticApps = [
  // HITL apps (legacy)
  { route: 'hitl/human-approval-gate' },
  // StoneOS Productivity Suite (launcher-visible)
  { route: 'productivity/stoneos-notes' },
  { route: 'productivity/stoneos-todo' },
  ${OFFICIAL_APPS_MARKER}
  // Business Core
  { route: 'business-core/stoneos-marketplace' },
  // Construction
  { route: 'construction/stoneos-construction-technical-coordination' },
  // Finance
  { route: 'finance/stoneos-accounting' },
  { route: 'finance/stoneos-billing' },
  // Food & Beverage
  { route: 'food-beverage/stoneos-recipes' },
];

module.exports = sommaticApps;
`,
    );
    assert.equal(evaluate(content).length, 3 + APPS.length);
  });

  test('is idempotent and independent of the insertion order', () => {
    const forward = addAll(LEGACY_OFFICIAL_APPS, APPS);
    const backward = addAll(LEGACY_OFFICIAL_APPS, [...APPS].reverse());
    const twice = addAll(forward, APPS);

    assert.equal(backward, forward);
    assert.equal(twice, forward);
    assert.equal(upsertOfficialApp(forward, APPS[0], STYLE).changed, false);
  });

  test('removing every managed entry restores the original bytes', () => {
    let content = addAll(LEGACY_OFFICIAL_APPS, APPS);
    for (const app of APPS) {
      const result = removeOfficialApp(content, { slug: app.slug }, STYLE);
      assert.equal(result.changed, true);
      content = result.content;
    }

    assert.equal(content, LEGACY_OFFICIAL_APPS);
  });

  test('never edits or duplicates hand-written entries', () => {
    const sameRoute = upsertOfficialApp(
      LEGACY_OFFICIAL_APPS,
      { category: 'productivity', slug: 'stoneos-notes' },
      STYLE,
    );
    assert.equal(sameRoute.changed, false);
    assert.equal(sameRoute.managed, false);

    assert.throws(
      () => upsertOfficialApp(LEGACY_OFFICIAL_APPS, { category: 'finance', slug: 'stoneos-notes' }, STYLE),
      /already registered/,
    );

    const removal = removeOfficialApp(LEGACY_OFFICIAL_APPS, { slug: 'stoneos-notes' }, STYLE);
    assert.equal(removal.changed, false);
    assert.equal(removal.handWritten, true);
  });

  test('refuses a managed slug under another category', () => {
    const content = addAll(LEGACY_OFFICIAL_APPS, APPS.slice(0, 1));
    assert.throws(
      () => upsertOfficialApp(content, { category: 'sales', slug: 'stoneos-billing' }, STYLE),
      /already registered/,
    );
  });

  test('finds entries with their suite header', () => {
    const content = addAll(LEGACY_OFFICIAL_APPS, APPS);
    assert.deepEqual(findOfficialApp(content, 'stoneos-recipes'), {
      route: 'food-beverage/stoneos-recipes',
      category: 'food-beverage',
      slug: 'stoneos-recipes',
      header: 'Food & Beverage',
      managed: true,
    });
    assert.equal(findOfficialApp(content, 'stoneos-notes').managed, false);
    assert.equal(findOfficialApp(content, 'stoneos-missing'), null);
  });

  test('adds the missing comma of the last hand-written entry', () => {
    const content = "module.exports = [\n  { route: 'hitl/a' }\n];\n";
    const result = upsertOfficialApp(
      content,
      { category: 'finance', slug: 'stoneos-billing', header: 'Finance' },
      STYLE,
    );
    assert.match(result.content, /\{ route: 'hitl\/a' \},\n/);
    assert.equal(evaluate(result.content).length, 2);
  });
});

describe('namespaces registry', () => {
  test('creates the registry and renders entries the way prettier prints them', () => {
    const result = upsertNamespace(null, { slug: 'stoneos-billing' }, STYLE);
    assert.equal(result.changed, true);
    assert.ok(
      result.content.includes(
        `  ${NAMESPACES_MARKER}\n  {\n    name: 'stoneos-billing',\n    root: 'namespaces/stoneos-billing',\n    prefix: '/apps/stoneos-billing/v1',\n  },\n];\n`,
      ),
    );
    assert.deepEqual(evaluate(result.content), [
      { name: 'stoneos-billing', root: 'namespaces/stoneos-billing', prefix: '/apps/stoneos-billing/v1' },
    ]);
  });

  test('keeps entries sorted by name, is idempotent and fully reversible', () => {
    const slugs = ['stoneos-treasury', 'stoneos-accounting', 'stoneos-billing'];
    const forward = addNamespaces(newNamespacesRegistry(), slugs);
    const backward = addNamespaces(newNamespacesRegistry(), [...slugs].reverse());

    assert.equal(backward, forward);
    assert.deepEqual(
      evaluate(forward).map((entry) => entry.name),
      ['stoneos-accounting', 'stoneos-billing', 'stoneos-treasury'],
    );
    assert.equal(upsertNamespace(forward, { slug: 'stoneos-billing' }, STYLE).changed, false);
    assert.equal(findNamespace(forward, 'stoneos-billing').prefix, '/apps/stoneos-billing/v1');

    const emptied = slugs.reduce((current, slug) => removeNamespace(current, { slug }, STYLE).content, forward);
    assert.equal(emptied, newNamespacesRegistry());
  });

  test('keeps hand-written namespaces above the managed block', () => {
    const content =
      "module.exports = [\n  { name: 'platform', root: 'namespaces/platform', prefix: '/platform' },\n];\n";
    const added = upsertNamespace(content, { slug: 'stoneos-billing' }, STYLE).content;

    assert.deepEqual(
      evaluate(added).map((entry) => entry.name),
      ['platform', 'stoneos-billing'],
    );
    assert.equal(upsertNamespace(added, { slug: 'platform' }, STYLE).managed, false);
    assert.equal(removeNamespace(added, { slug: 'stoneos-billing' }, STYLE).content, content);
  });
});

describe('prettier parity', () => {
  const appEngineRoot =
    WORKSPACE_ROOT && path.join(WORKSPACE_ROOT, 'link-loom', 'link-loom-cloud', 'bsh.linkloom.cloud.app-engine.svc');
  const prettier = appEngineRoot && loadRepoPrettier(appEngineRoot);

  // Needs App Engine's own prettier, so it runs inside the workspace only.
  (prettier ? test : test.skip)('rendered registries are already prettier-formatted', async () => {
    const official = addAll(LEGACY_OFFICIAL_APPS, [
      ...APPS,
      {
        category: 'planning-performance',
        slug: 'stoneos-strategy-and-long-range-planning-x',
        header: 'Planning & Performance',
      },
    ]);
    const namespaces = addNamespaces(newNamespacesRegistry(), [
      'stoneos-a',
      'stoneos-construction-technical-coordination',
    ]);
    const options = { singleQuote: true, useTabs: false, tabWidth: 2, semi: true, parser: 'babel' };

    assert.equal(await prettier.format(official, options), official);
    assert.equal(await prettier.format(namespaces, options), namespaces);
    assert.equal(await prettier.format(newNamespacesRegistry(), options), newNamespacesRegistry());
  });
});
