import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  LEGACY_OFFICIAL_APPS,
  WORKSPACE_ROOT,
  createWorkspace,
  listTree,
  makeTempDir,
} from '../../app-engine-generators/tests/helpers.js';
import { NAMESPACES_MARKER, OFFICIAL_APPS_MARKER } from '../../app-engine-generators/src/lib/registry.js';
import { runCli, steps } from './helpers.js';

const evaluate = (source) => {
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, require: () => ({}) });
  return JSON.parse(JSON.stringify(module.exports));
};

const read = (filePath) => fs.readFileSync(filePath, 'utf8');
const TOKEN = /\{\{[A-Z][A-Z0-9_]*\}\}/;
const COPY = ['--description', 'Keeps the books.', '--description-es', 'Lleva los libros.'];

describe('create app', () => {
  let workspace;
  let officialRegistry;
  let namespacesRegistry;

  const createApp = (args) =>
    runCli(['create', 'app', ...args, '--json', '--cwd', workspace.rootDir], { env: workspace.env });

  beforeEach(() => {
    workspace = createWorkspace('create-app');
    officialRegistry = path.join(workspace.appEngineRoot, 'src/official-apps/index.js');
    namespacesRegistry = path.join(workspace.backendRoot, 'src/namespaces/index.js');
  });

  afterEach(() => workspace.cleanup());

  it('instantiates an app with backend from the manifest', async () => {
    const result = await createApp(['stoneos-accounting', ...COPY]);
    expect(result.code).toBe(0);
    const { project, warnings } = result.json();

    const appDir = path.join(workspace.appEngineRoot, 'src/official-apps/finance/stoneos-accounting');
    const namespaceDir = path.join(workspace.backendRoot, 'src/namespaces/stoneos-accounting');
    expect(listTree(appDir)).toEqual([
      'commands.contribution.mjs',
      'definition.js',
      'files/icon.svg',
      'files/logo.bin',
      'files/manifest.json',
      'files/src/i18n/en.js',
      'files/src/i18n/es.js',
      'files/src/services/__tests__/records.backend.service.test.js',
      'files/src/services/__tests__/records.service.test.js',
      'files/src/services/app-backend.service.js',
      'files/src/services/records.backend.service.js',
      'files/src/services/records.service.js',
      'files/src/views/accounting-home.jsx',
    ]);
    expect(listTree(namespaceDir)).toEqual([
      'constants/app.constants.js',
      'models/index.js',
      'routes/router.js',
      'services/index.js',
      'services/record/record.service.js',
      'tests/record.service.test.js',
    ]);

    const written = [
      ...listTree(appDir).map((name) => path.join(appDir, name)),
      ...listTree(namespaceDir).map((name) => path.join(namespaceDir, name)),
    ];
    for (const file of written.filter((candidate) => !candidate.endsWith('.bin'))) {
      expect(read(file)).not.toMatch(TOKEN);
    }

    const definition = evaluate(read(path.join(appDir, 'definition.js')));
    expect(definition.slug).toBe('stoneos-accounting');
    expect(definition.description).toBe('Keeps the books.');
    expect(definition.backend).toEqual({ namespace: 'stoneos-accounting' });
    expect(definition.tags).toEqual(['stoneos', 'finance', 'stoneos-accounting']);
    expect(read(path.join(appDir, 'files/src/i18n/es.js'))).toMatch(/description: "Lleva los libros\."/);
    expect(read(path.join(appDir, 'files/src/services/app-backend.service.js'))).toMatch(
      /'\/apps\/stoneos-accounting\/v1'/,
    );
    expect(read(path.join(appDir, 'files/src/services/records.service.js'))).toMatch(
      /from '\.\/records\.backend\.service'/,
    );
    expect(read(path.join(namespaceDir, 'services/record/record.service.js'))).toMatch(
      /class FinanceAccountingRecordService/,
    );
    expect(read(path.join(namespaceDir, 'constants/app.constants.js'))).toMatch(/DATABASE_NAME = 'stoneos-accounting'/);
    expect(read(path.join(namespaceDir, 'tests/record.service.test.js'))).toMatch(/Accounting \(Finance \/ finance\)/);
    expect(fs.readFileSync(path.join(appDir, 'files/logo.bin'))).toEqual(
      fs.readFileSync(path.join(workspace.appEngineRoot, 'src/scaffolds/app/stoneos-business-app/files/logo.bin')),
    );

    expect(read(officialRegistry)).toContain(
      `  ${OFFICIAL_APPS_MARKER}\n  // Finance\n  { route: 'finance/stoneos-accounting' },\n];`,
    );
    expect(evaluate(read(namespacesRegistry))).toEqual([
      { name: 'stoneos-accounting', root: 'namespaces/stoneos-accounting', prefix: '/apps/stoneos-accounting/v1' },
    ]);

    expect(project.placeholders.CLASS_PREFIX).toBe('FinanceAccounting');
    expect(project.backend).toBe(true);
    expect(project.frontend.dataLayer).toBe('backend');
    expect([...project.frontend.droppedLayerFiles].sort()).toEqual([
      'src/services/__tests__/records.data.service.test.js',
      'src/services/records.data.service.js',
    ]);
    expect(project.frontend.droppedCommands).toEqual([]);
    expect(read(path.join(appDir, 'commands.contribution.mjs'))).toMatch(/'stoneos\.accounting\.record-review'/);
    expect(warnings.some((warning) => warning.includes('Spanish name missing'))).toBe(true);
    expect(warnings.some((warning) => warning.includes('icon.svg is the template placeholder'))).toBe(true);
    expect(warnings.some((warning) => warning.includes('agent signals'))).toBe(false);
    expect(definition.pricing).toEqual({ model: 'free', basis: 'included', terms: 'Incluida en la suite' });
    expect(project.pricing).toEqual(definition.pricing);
    expect(warnings.some((warning) => warning.includes('charges for something'))).toBe(false);
  });

  it('carries the catalog price and the Spanish name of the manifest, and reports a price that charges', async () => {
    const recipes = await createApp(['stoneos-recipes', ...COPY]);
    expect(recipes.code).toBe(0);
    expect(recipes.json().project.pricing).toEqual({
      model: 'free',
      basis: 'paid',
      terms: "Paga por sede (el chef's plan)",
    });
    expect(recipes.json().warnings.some((warning) => warning.includes('charges for something'))).toBe(true);

    const recipesDir = path.join(workspace.appEngineRoot, 'src/official-apps/food-beverage/stoneos-recipes');
    const definitionSource = read(path.join(recipesDir, 'definition.js'));
    expect(evaluate(definitionSource).pricing).toEqual({
      model: 'free',
      basis: 'paid',
      terms: 'Paga por sede (el chef’s plan)',
    });
    expect(definitionSource).toMatch(/\n {2}pricing: \{\n {4}model: 'free',\n {4}basis: 'paid',\n/);

    const billing = await createApp(['stoneos-billing', ...COPY]);
    expect(billing.code).toBe(0);
    const billingDir = path.join(workspace.appEngineRoot, 'src/official-apps/finance/stoneos-billing');
    expect(read(path.join(billingDir, 'files/src/i18n/es.js'))).toMatch(/appName: 'Facturación'/);
    expect(billing.json().warnings.some((warning) => warning.includes('Spanish name'))).toBe(false);

    const marketplace = (await createApp(['stoneos-marketplace', ...COPY])).json();
    expect(marketplace.project.pricing.basis).toBe('free');
    expect(marketplace.warnings.some((warning) => warning.includes('comisión por transacción'))).toBe(true);
  });

  it('instantiates an app without backend on the App Data Store variant', async () => {
    const result = await createApp([
      'stoneos-accountant-hub',
      '--description',
      "The accountant's hub: every client in one place.",
      '--description-es',
      'El centro del contador.',
    ]);
    expect(result.code).toBe(0);
    const { project, warnings } = result.json();
    expect(project.backendNamespace).toBeNull();
    expect(project.registry.namespaces).toBeNull();

    const appDir = path.join(workspace.appEngineRoot, 'src/official-apps/finance/stoneos-accountant-hub');
    const definitionSource = read(path.join(appDir, 'definition.js'));
    const definition = evaluate(definitionSource);
    expect(definition.backend).toBeUndefined();
    expect(definition.description).toBe('The accountant’s hub: every client in one place.');
    expect(definitionSource).not.toMatch(/namespace/);

    expect(read(path.join(appDir, 'files/src/services/records.service.js'))).toBe(
      "// Views import this file only.\nexport { default } from './records.data.service';\n",
    );
    expect(read(path.join(appDir, 'files/src/services/records.data.service.js'))).toMatch(/'accountant-hub\.records'/);
    for (const dropped of [
      'records.backend.service.js',
      'app-backend.service.js',
      '__tests__/records.backend.service.test.js',
    ]) {
      expect(fs.existsSync(path.join(appDir, 'files/src/services', dropped))).toBe(false);
    }
    expect(fs.existsSync(path.join(workspace.backendRoot, 'src/namespaces'))).toBe(false);

    const commands = read(path.join(appDir, 'commands.contribution.mjs'));
    expect(commands).toMatch(/'stoneos\.accountant-hub\.open'/);
    expect(commands).not.toMatch(/record-review/);
    expect(project.frontend.droppedCommands).toEqual(['stoneos.accountant-hub.record-review']);
    expect(warnings.some((warning) => warning.includes('declare its agent signals in definition.js'))).toBe(true);
    expect(read(officialRegistry)).toContain("{ route: 'finance/stoneos-accountant-hub' }");
  });

  it('refuses to overwrite an existing app unless --force, which replaces it', async () => {
    expect((await createApp(['stoneos-billing', ...COPY])).code).toBe(0);
    const appDir = path.join(workspace.appEngineRoot, 'src/official-apps/finance/stoneos-billing');
    fs.writeFileSync(path.join(appDir, 'files/extra.txt'), 'agent work');

    const again = await createApp(['stoneos-billing', ...COPY]);
    expect(again.code).toBe(3);
    expect(again.json().errors[0]).toMatchObject({ code: 'E_TARGET_EXISTS', next: ['Pass --force to replace it'] });
    expect(fs.existsSync(path.join(appDir, 'files/extra.txt'))).toBe(true);

    const forced = await createApp(['stoneos-billing', ...COPY, '--force']);
    expect(forced.code).toBe(0);
    expect(fs.existsSync(path.join(appDir, 'files/extra.txt'))).toBe(false);
    expect(read(officialRegistry).match(/stoneos-billing/g)).toHaveLength(1);
  });

  it('asks a slug outside the manifest for its name and suite, and every app for its store copy', async () => {
    const missingNames = await createApp(['stoneos-sample-probe', ...COPY]);
    expect(missingNames.code).toBe(2);
    expect(missingNames.json().errors[0]).toMatchObject({ code: 'E_VALIDATION', missing: ['name', 'suite'] });

    const missingCopy = await createApp(['stoneos-billing']);
    expect(missingCopy.code).toBe(2);
    expect(missingCopy.json().errors[0].missing).toEqual(['description', 'descriptionEs']);

    const created = await createApp([
      'stoneos-sample-probe',
      '--name',
      'Sample Probe',
      '--name-es',
      'Sonda de muestra',
      '--suite',
      'samples',
      '--suite-name',
      'Samples',
      ...COPY,
    ]);
    expect(created.code).toBe(0);
    const { project, warnings } = created.json();
    expect(project.category).toBe('samples');
    expect(project.placeholders.CLASS_PREFIX).toBe('SamplesSampleProbe');
    expect(warnings.some((warning) => warning.includes('Spanish'))).toBe(false);
    expect(
      read(path.join(workspace.appEngineRoot, 'src/official-apps/samples/stoneos-sample-probe/files/src/i18n/es.js')),
    ).toMatch(/Sonda de muestra/);
    expect(warnings.some((warning) => warning.startsWith('Catalog price missing'))).toBe(true);
    const definition = evaluate(
      read(path.join(workspace.appEngineRoot, 'src/official-apps/samples/stoneos-sample-probe/definition.js')),
    );
    expect(definition.pricing).toEqual({ model: 'free' });

    const priced = await createApp([
      'stoneos-priced-probe',
      '--name',
      'Priced Probe',
      '--suite',
      'samples',
      '--price',
      'Gratuita',
      ...COPY,
    ]);
    expect(priced.code).toBe(0);
    expect(priced.json().project.pricing).toEqual({ model: 'free', basis: 'free', terms: 'Gratuita' });
  });

  it('writes an App Store category of the closed catalog, not the suite folder', async () => {
    const category = async (slug, flags = []) => {
      const result = await createApp([slug, '--name', 'Probe', '--suite', ...flags, ...COPY]);
      expect(result.code).toBe(0);
      const { project } = result.json();
      const definition = evaluate(
        read(path.join(workspace.appEngineRoot, `src/official-apps/${project.category}/${slug}/definition.js`)),
      );
      expect(definition.category).toBe(project.storeCategory);
      return { folder: project.category, store: definition.category };
    };

    expect(await category('stoneos-probe-one', ['samples'])).toEqual({ folder: 'samples', store: 'operations' });
    expect(await category('stoneos-probe-two', ['finance'])).toEqual({ folder: 'finance', store: 'finance' });
    expect(await category('stoneos-probe-three', ['human-resources'])).toEqual({
      folder: 'human-resources',
      store: 'people',
    });
    expect(await category('stoneos-probe-four', ['samples', '--store-category', 'sales'])).toEqual({
      folder: 'samples',
      store: 'sales',
    });

    const refused = await createApp([
      'stoneos-probe-five',
      '--name',
      'Probe',
      '--suite',
      'samples',
      '--store-category',
      'hospitality',
      ...COPY,
    ]);
    expect(refused.code).toBe(2);
    expect(refused.json().errors[0].message).toMatch(
      /--store-category must be one of operations, sales, finance, people/,
    );
  });

  it('lands apps created at the same time in the registries, in canonical order', async () => {
    const slugs = [
      'stoneos-billing',
      'stoneos-accounting',
      'stoneos-marketplace',
      'stoneos-recipes',
      'stoneos-accountant-hub',
    ];
    const results = await Promise.all(slugs.map((slug) => createApp([slug, ...COPY])));
    results.forEach((result) => expect(result.code).toBe(0));

    expect(read(officialRegistry)).toContain(`  ${OFFICIAL_APPS_MARKER}
  // Business Core
  { route: 'business-core/stoneos-marketplace' },
  // Finance
  { route: 'finance/stoneos-accountant-hub' },
  { route: 'finance/stoneos-accounting' },
  { route: 'finance/stoneos-billing' },
  // Food & Beverage
  { route: 'food-beverage/stoneos-recipes' },
];`);
    const namespaces = read(namespacesRegistry);
    expect(namespaces).toContain(NAMESPACES_MARKER);
    expect(evaluate(namespaces).map((entry) => entry.name)).toEqual([
      'stoneos-accounting',
      'stoneos-billing',
      'stoneos-marketplace',
      'stoneos-recipes',
    ]);
  });

  it('plans with --dry-run, writing nothing, and reports only rendering and writing as progress', async () => {
    const planned = await createApp(['stoneos-billing', ...COPY, '--dry-run']);
    expect(planned.code).toBe(0);
    const { plan, project, dryRun } = planned.json();
    expect(dryRun).toBe(true);
    expect(plan.create.map((file) => file.path)).toContain(
      'app-engine/src/official-apps/finance/stoneos-billing/definition.js',
    );
    expect(plan.create.map((file) => file.path)).toContain('backend/src/namespaces/index.js');
    expect(plan.modify.map((file) => file.path)).toEqual(['app-engine/src/official-apps/index.js']);
    expect(project.registry.officialApps.route).toBe('finance/stoneos-billing');
    expect(fs.existsSync(path.join(workspace.appEngineRoot, 'src/official-apps/finance'))).toBe(false);
    expect(read(officialRegistry)).toBe(LEGACY_OFFICIAL_APPS);
    expect(planned.stderr).toBe('');

    const created = await createApp(['stoneos-billing', ...COPY]);
    expect(steps(created.stderr)).toEqual(['render', 'write', 'done']);
  });

  it('runs only inside the workspace', async () => {
    const outside = await runCli([
      'create',
      'app',
      'stoneos-billing',
      ...COPY,
      '--json',
      '--cwd',
      makeTempDir('outside'),
    ]);
    expect(outside.code).toBe(3);
    expect(outside.json().errors[0]).toMatchObject({ code: 'E_NOT_AVAILABLE' });
    expect(outside.json().errors[0].message).toMatch(/runs inside the BSH workspace/);
  });
});

// The same app as stoneos/tools/new-app.mjs, byte for byte, on copies of the real scaffolds and registries.
(WORKSPACE_ROOT ? describe : describe.skip)('create app against new-app.mjs', () => {
  const cloud = path.join(WORKSPACE_ROOT || '', 'link-loom', 'link-loom-cloud');
  const appEngine = path.join(cloud, 'bsh.linkloom.cloud.app-engine.svc');
  const backend = path.join(cloud, 'bsh.linkloom.cloud.backend.svc');
  const copies = {
    ae: {
      root: appEngine,
      paths: [
        '.prettierrc',
        'package.json',
        'src/utils/file-tree.reader.js',
        'src/scaffolds/app/stoneos-business-app',
        'src/official-apps/index.js',
      ],
    },
    be: { root: backend, paths: ['.prettierrc', 'package.json', 'scaffolds/app-namespace', 'src/namespaces/index.js'] },
  };
  let rootDir;

  const copyRepositories = (side) => {
    for (const [name, { root, paths }] of Object.entries(copies)) {
      for (const relativePath of paths.filter((candidate) => fs.existsSync(path.join(root, candidate)))) {
        fs.cpSync(path.join(root, relativePath), path.join(rootDir, side, name, relativePath), { recursive: true });
      }
      fs.symlinkSync(path.join(root, 'node_modules'), path.join(rootDir, side, name, 'node_modules'), 'dir');
    }
  };

  const envFor = (side) => ({
    STONEOS_APP_ENGINE_ROOT: path.join(rootDir, side, 'ae'),
    STONEOS_BACKEND_ROOT: path.join(rootDir, side, 'be'),
    STONEOS_MANIFEST: path.join(WORKSPACE_ROOT, 'stoneos/docs/progress/manifest.json'),
    STONEOS_LOCK_DIR: path.join(rootDir, 'locks'),
  });

  beforeAll(() => {
    rootDir = makeTempDir('create-app-parity');
    copyRepositories('new-app');
    copyRepositories('cli');
  });

  afterAll(() => fs.rmSync(rootDir, { recursive: true, force: true }));

  it.each(['stoneos-fixed-assets', 'stoneos-accountant-hub'])(
    'writes %s exactly as new-app.mjs does',
    async (slug) => {
      const copy = [
        '--description',
        'Track what the business owns.',
        '--description-es',
        'Lleva lo que tiene tu negocio.',
      ];
      const newApp = spawnSync(
        process.execPath,
        [path.join(WORKSPACE_ROOT, 'stoneos/tools/new-app.mjs'), slug, ...copy, '--json'],
        {
          encoding: 'utf8',
          env: { ...process.env, ...envFor('new-app') },
        },
      );
      expect(newApp.status).toBe(0);

      const created = await runCli(['create', 'app', slug, ...copy, '--json', '--cwd', rootDir], {
        env: { ...envFor('cli'), STONEOS_LOCK_MODULE: path.join(WORKSPACE_ROOT, 'stoneos/tools/build-stack/lock.mjs') },
      });
      expect(created.code).toBe(0);

      for (const name of ['ae', 'be']) {
        const left = path.join(rootDir, 'new-app', name);
        const right = path.join(rootDir, 'cli', name);
        const files = listTree(left).filter((file) => !file.startsWith('node_modules'));
        expect(listTree(right).filter((file) => !file.startsWith('node_modules'))).toEqual(files);
        for (const file of files) {
          expect([
            file,
            fs.readFileSync(path.join(right, file)).equals(fs.readFileSync(path.join(left, file))),
          ]).toEqual([file, true]);
        }
      }
    },
    120000,
  );
});
