// Fixture templates and workspaces for create app, ported from stoneos/tools/tests/helpers.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findWorkspace } from '../src/lib/workspace.js';

/** The BSH workspace this checkout lives in, or null (CI): tests that read the real repositories need it. */
export const WORKSPACE_ROOT = findWorkspace(path.dirname(fileURLToPath(import.meta.url)));

export const makeTempDir = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));

const writeFiles = (rootDir, files) => {
  for (const [relativePath, content] of Object.entries(files)) {
    const filePath = path.join(rootDir, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
};

export const LEGACY_OFFICIAL_APPS = `const sommaticApps = [
  // HITL apps (legacy)
  { route: 'hitl/human-approval-gate' },
  // StoneOS Productivity Suite (launcher-visible)
  { route: 'productivity/stoneos-notes' },
  { route: 'productivity/stoneos-todo' },
];

module.exports = sommaticApps;
`;

export const PLACEHOLDER_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">\n  <title>{{APP_NAME}}</title>\n  <rect width="48" height="48" rx="10" fill="#9AA0A6"/>\n</svg>\n';

const FRONTEND_TEMPLATE = {
  'official/definition.js': `module.exports = {
  slug: '{{APP_SLUG}}',
  name: '{{APP_NAME}}',
  description: '{{APP_DESCRIPTION}}',
  category: '{{STORE_CATEGORY}}',
  pricing: { model: 'free' },
  version: '1.0.0',
  icon: { type: 'svg', path: '/icon.svg' },
  tags: ['stoneos', '{{SUITE_SLUG}}', '{{APP_SLUG}}'],
  backend: { namespace: '{{APP_SLUG}}' },
  manifest: {
    entry_route: '/',
    supported_launch_modes: ['launcher', 'task'],
  },
};
`,
  'official/commands.contribution.mjs': `export default [
  { id: 'stoneos.{{APP_SHORT}}.open', label: 'Open {{APP_NAME}}' },
  { id: 'stoneos.{{APP_SHORT}}.record-review', label: 'Review a record of {{APP_NAME}}' },
];
`,
  'files/icon.svg': PLACEHOLDER_ICON,
  'files/manifest.json': '{\n  "name": "{{APP_NAME}}",\n  "description": "{{APP_DESCRIPTION}}"\n}\n',
  'files/src/i18n/en.js':
    "export default {\n  appName: '{{APP_NAME}}',\n  description: '{{APP_DESCRIPTION}}',\n  suite: `{{SUITE_NAME}}`,\n};\n",
  'files/src/i18n/es.js':
    'export default {\n  appName: \'{{APP_NAME_ES}}\',\n  description: "{{APP_DESCRIPTION_ES}}",\n};\n',
  'files/src/services/records.service.js':
    "// Views import this file only.\nexport { default } from './records.backend.service';\n",
  'files/src/services/app-backend.service.js': "const API_PREFIX = '{{API_PREFIX}}';\n\nexport default API_PREFIX;\n",
  'files/src/services/records.backend.service.js':
    "import API_PREFIX from './app-backend.service';\n\nexport const variant = 'namespace';\nexport default API_PREFIX;\n",
  'files/src/services/records.data.service.js':
    "const COLLECTION = '{{APP_SHORT}}.records';\n\nexport const variant = 'data-store';\nexport default COLLECTION;\n",
  'files/src/services/__tests__/records.backend.service.test.js':
    "import { variant } from '../records.backend.service';\nexport const expected = 'namespace';\nexport { variant };\n",
  'files/src/services/__tests__/records.data.service.test.js':
    "import { variant } from '../records.data.service';\nexport const expected = 'data-store';\nexport { variant };\n",
  'files/src/services/__tests__/records.service.test.js':
    "import RecordsService from '../records.service';\nexport default RecordsService;\n",
  'files/src/views/{{APP_SHORT}}-home.jsx': 'export const Home = () => null;\n',
};

const SCAFFOLD_INDEX = `const DATA_LAYERS = {
  backend: {
    module: './records.backend.service',
    files: [
      '/src/services/app-backend.service.js',
      '/src/services/records.backend.service.js',
      '/src/services/__tests__/records.backend.service.test.js',
    ],
    commands: ['stoneos.{{APP_SHORT}}.record-review'],
  },
  data: {
    module: './records.data.service',
    files: ['/src/services/records.data.service.js', '/src/services/__tests__/records.data.service.test.js'],
  },
};

const STORE_CATEGORY_NAMES = ['operations', 'sales', 'finance', 'people'];
const storeCategoryOf = (suite) => ({ finance: 'finance', sales: 'sales', 'human-resources': 'people' })[suite] || 'operations';

module.exports = { slug: 'stoneos-business-app', DATA_LAYERS, STORE_CATEGORY_NAMES, storeCategoryOf };
`;

const BACKEND_TEMPLATE = {
  'constants/app.constants.js':
    "const DATABASE_NAME = '{{DATABASE_NAME}}';\nconst API_PREFIX = '{{API_PREFIX}}';\n\nmodule.exports = { DATABASE_NAME, API_PREFIX };\n",
  'services/record/record.service.js':
    'class {{CLASS_PREFIX}}RecordService {}\n\nmodule.exports = {{CLASS_PREFIX}}RecordService;\n',
  'services/index.js': "module.exports = {\n  {{CLASS_PREFIX}}RecordService: require('./record/record.service'),\n};\n",
  'models/index.js': 'module.exports = {};\n',
  'routes/router.js': "module.exports = { record: require('./api/record/record.routes') };\n",
  'tests/record.service.test.js':
    "// {{APP_NAME}} ({{SUITE_NAME}} / {{SUITE_SLUG}})\nconst test = require('node:test');\ntest('{{APP_SLUG}}', () => {});\n",
};

export const MANIFEST = {
  version: 1,
  suites: [
    { slug: 'finance', name: 'Finance', apps: ['stoneos-accounting', 'stoneos-billing', 'stoneos-accountant-hub'] },
    { slug: 'business-core', name: 'Business Core', apps: ['stoneos-marketplace'] },
    { slug: 'food-beverage', name: 'Food & Beverage', apps: ['stoneos-recipes'] },
  ],
  apps: [
    {
      slug: 'stoneos-accounting',
      name: 'Accounting',
      suite: 'finance',
      suite_name: 'Finance',
      category: 'finance',
      backend: true,
      price: 'Incluida en la suite',
      description: '',
    },
    {
      slug: 'stoneos-billing',
      name: 'Billing',
      name_es: 'Facturación',
      suite: 'finance',
      suite_name: 'Finance',
      category: 'finance',
      backend: true,
      price: 'Incluida',
      description: '',
    },
    {
      slug: 'stoneos-accountant-hub',
      name: 'Accountant Hub',
      suite: 'finance',
      suite_name: 'Finance',
      category: 'finance',
      backend: false,
      price: 'Gratis para contadores',
      description: "The accountant's hub: every client in one place.",
    },
    {
      slug: 'stoneos-marketplace',
      name: 'Marketplace',
      suite: 'business-core',
      suite_name: 'Business Core',
      category: 'business-core',
      backend: true,
      price: 'Gratuita para comprar; comisión por transacción',
      description: '',
    },
    {
      slug: 'stoneos-recipes',
      name: 'Recipes & Prep',
      suite: 'food-beverage',
      suite_name: 'Food & Beverage',
      category: 'food-beverage',
      backend: true,
      price: "Paga por sede (el chef's plan)",
      description: '',
    },
  ],
};

/**
 * Two throwaway folders shaped like App Engine and the LLC backend, with fixture templates, a manifest and a lock
 * directory. Returns the environment that points create app at them (and keeps prettier out of it).
 */
export function createWorkspace(prefix = 'workspace') {
  const rootDir = makeTempDir(prefix);
  const appEngineRoot = path.join(rootDir, 'app-engine');
  const backendRoot = path.join(rootDir, 'backend');
  const prettierConfig = '{\n  "singleQuote": true,\n  "useTabs": false,\n  "tabWidth": 2,\n  "semi": true\n}\n';

  const appEngineFiles = {
    '.prettierrc': prettierConfig,
    'src/official-apps/index.js': LEGACY_OFFICIAL_APPS,
    'src/official-apps/productivity/stoneos-notes/definition.js': "module.exports = { slug: 'stoneos-notes' };\n",
  };
  for (const [relativePath, content] of Object.entries(FRONTEND_TEMPLATE)) {
    appEngineFiles[`src/scaffolds/app/stoneos-business-app/${relativePath}`] = content;
  }
  appEngineFiles['src/scaffolds/app/stoneos-business-app/index.js'] = SCAFFOLD_INDEX;
  writeFiles(appEngineRoot, appEngineFiles);
  fs.writeFileSync(
    path.join(appEngineRoot, 'src/scaffolds/app/stoneos-business-app/files/logo.bin'),
    Buffer.from([0, 1, 2, 123, 123, 65, 80, 80, 95, 78, 65, 77, 69, 125, 125, 0]),
  );

  const backendFiles = { '.prettierrc': prettierConfig, 'src/routes/router.js': 'module.exports = {};\n' };
  for (const [relativePath, content] of Object.entries(BACKEND_TEMPLATE)) {
    backendFiles[`scaffolds/app-namespace/${relativePath}`] = content;
  }
  writeFiles(backendRoot, backendFiles);

  const manifestPath = path.join(rootDir, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(MANIFEST, null, 2)}\n`);

  const env = {
    STONEOS_APP_ENGINE_ROOT: appEngineRoot,
    STONEOS_BACKEND_ROOT: backendRoot,
    STONEOS_MANIFEST: manifestPath,
    STONEOS_LOCK_DIR: path.join(rootDir, 'locks'),
    STONEOS_LOCK_MODULE: path.join(rootDir, 'no-lock-module.mjs'),
  };

  return {
    rootDir,
    appEngineRoot,
    backendRoot,
    manifestPath,
    env,
    cleanup: () => fs.rmSync(rootDir, { recursive: true, force: true }),
  };
}

export function listTree(rootDir) {
  const files = [];
  const walk = (relativeDir) => {
    for (const entry of fs.readdirSync(path.join(rootDir, relativeDir), { withFileTypes: true })) {
      const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(relativePath);
        continue;
      }
      files.push(relativePath);
    }
  };
  walk('');
  return files.sort();
}
