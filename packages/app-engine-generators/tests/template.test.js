import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  PLACEHOLDER_TOKENS,
  buildPlaceholderValues,
  droppedLayerCommands,
  placeholderDrift,
  removeBackendNamespace,
  removeCommandEntries,
  replacePlaceholders,
  selectDataLayer,
  setDefinitionPricing,
} from '../src/lib/template.js';

const APP = {
  slug: 'stoneos-accountant-hub',
  name: "Accountant's Hub",
  nameEs: 'Centro del contador',
  description: 'Say "hi" to `every` client ${now}',
  descriptionEs: 'Todos los clientes & sus libros',
  suite: 'finance',
  suiteName: 'Finance',
  category: 'finance',
  storeCategory: 'finance',
};

function evaluate(source) {
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports });
  return JSON.parse(JSON.stringify(module.exports));
}

describe('placeholder values', () => {
  test('derives the contract tokens from the app', () => {
    const values = buildPlaceholderValues(APP);
    assert.deepEqual(values, {
      APP_SLUG: 'stoneos-accountant-hub',
      APP_SHORT: 'accountant-hub',
      APP_NAME: "Accountant's Hub",
      APP_NAME_ES: 'Centro del contador',
      APP_DESCRIPTION: 'Say "hi" to `every` client ${now}',
      APP_DESCRIPTION_ES: 'Todos los clientes & sus libros',
      SUITE_SLUG: 'finance',
      SUITE_NAME: 'Finance',
      CLASS_PREFIX: 'FinanceAccountantHub',
      DATABASE_NAME: 'stoneos-accountant-hub',
      API_PREFIX: '/apps/stoneos-accountant-hub/v1',
      CATEGORY: 'finance',
      STORE_CATEGORY: 'finance',
    });

    assert.deepEqual(Object.keys(values), PLACEHOLDER_TOKENS);
    assert.deepEqual(placeholderDrift([...PLACEHOLDER_TOKENS]), { missing: [], extra: [] });
    assert.deepEqual(placeholderDrift(['APP_SLUG', 'APP_ICON']).extra, ['APP_ICON']);
    assert.equal(
      buildPlaceholderValues({ ...APP, slug: 'stoneos-marketplace-ads', suite: 'business-core' }).CLASS_PREFIX,
      'BusinessCoreMarketplaceAds',
    );
    assert.equal(buildPlaceholderValues({ ...APP, slug: 'sample-probe', suite: 'samples' }).APP_SHORT, 'sample-probe');
  });
});

describe('placeholder replacement', () => {
  const values = buildPlaceholderValues(APP);

  test('escapes values for the string literal they land in', () => {
    const source = [
      'module.exports = {',
      "  single: '{{APP_NAME}}',",
      '  double: "{{APP_DESCRIPTION}}",',
      '  template: `{{APP_DESCRIPTION}} / ${1 + 1}`,',
      "  nested: `${'{{APP_NAME}}'}`,",
      '  // {{APP_NAME}} in a comment',
      "  className: '{{CLASS_PREFIX}}RecordService',",
      '};',
    ].join('\n');
    const { text, unknownTokens } = replacePlaceholders(source, values, 'definition.js');
    const exported = evaluate(text);

    assert.equal(exported.single, 'Accountant\u2019s Hub');
    assert.match(text, /single: 'Accountant\u2019s Hub',/);
    assert.equal(exported.double, APP.description);
    assert.equal(exported.template, `${APP.description} / 2`);
    assert.equal(exported.nested, 'Accountant\u2019s Hub');
    assert.equal(exported.className, 'FinanceAccountantHubRecordService');
    assert.match(text, /\/\/ Accountant's Hub in a comment/);
    assert.deepEqual(unknownTokens, []);
  });

  test('escapes JSON strings and markup', () => {
    const json = replacePlaceholders('{ "name": "{{APP_DESCRIPTION}}" }', values, 'manifest.json').text;
    assert.equal(JSON.parse(json).name, APP.description);

    const svg = replacePlaceholders('<title>{{APP_DESCRIPTION_ES}}</title>', values, 'icon.svg').text;
    assert.equal(svg, '<title>Todos los clientes &amp; sus libros</title>');
  });

  test('leaves unknown tokens and JSX object literals alone', () => {
    const { text, unknownTokens } = replacePlaceholders(
      "const a = '{{NOT_A_TOKEN}}';\nconst b = <div style={{ color: 'red' }} />;\n",
      values,
      'x.jsx',
    );
    assert.equal(text, "const a = '{{NOT_A_TOKEN}}';\nconst b = <div style={{ color: 'red' }} />;\n");
    assert.deepEqual(unknownTokens, ['NOT_A_TOKEN']);
  });
});

describe('data layers', () => {
  const dataLayers = {
    backend: {
      module: './records.backend.service',
      files: [
        '/src/services/app-backend.service.js',
        '/src/services/records.backend.service.js',
        '/src/services/__tests__/records.backend.service.test.js',
      ],
    },
    data: {
      module: './records.data.service',
      files: [
        '/src/services/records.data.service.js',
        '/src/services/__tests__/records.data.service.test.js',
        '/src/services/gone.js',
      ],
    },
  };
  const files = [
    'src/main.jsx',
    'src/services/__tests__/records.backend.service.test.js',
    'src/services/__tests__/records.data.service.test.js',
    'src/services/app-backend.service.js',
    'src/services/records.backend.service.js',
    'src/services/records.data.service.js',
    'src/services/records.service.js',
  ];

  test('keeps the backend layer for apps with a namespace', () => {
    const layer = selectDataLayer(files, dataLayers, true);
    assert.equal(layer.selected, 'backend');
    assert.deepEqual(layer.dropped, [
      'src/services/__tests__/records.data.service.test.js',
      'src/services/records.data.service.js',
    ]);
    assert.equal(layer.moduleRewrite, null);
    assert.deepEqual(layer.missing, ['src/services/gone.js']);
  });

  test('keeps the App Data Store layer and repoints the service entry for apps without backend', () => {
    const layer = selectDataLayer(files, dataLayers, false);
    assert.equal(layer.selected, 'data');
    assert.deepEqual(layer.kept, [
      'src/main.jsx',
      'src/services/__tests__/records.data.service.test.js',
      'src/services/records.data.service.js',
      'src/services/records.service.js',
    ]);
    assert.deepEqual(layer.moduleRewrite, { from: './records.backend.service', to: './records.data.service' });
  });

  test('refuses declarations without a backend layer or with an ambiguous alternative', () => {
    assert.throws(() => selectDataLayer(files, { data: dataLayers.data }, false), /no "backend" layer/);
    assert.throws(() => selectDataLayer(files, { ...dataLayers, other: dataLayers.data }, false), /exactly one layer/);
  });
});

describe('commands of a data layer', () => {
  const COMMANDS = `// Commands, with a comment that names 'stoneos.hub.record-review'.
export default [
  {
    id: 'stoneos.hub.open',
    label: '/hub-open',
    schema: { type: 'object', properties: {} },
  },
  {
    id: 'stoneos.hub.record-review',
    description: 'Ask for a review, {record_id}',
    handler: { input_static: { mode: 'review' }, input_passthrough: ['record_id', 'note'] },
  },
  {
    id: "stoneos.hub.record-open",
    handler: { input_static: { mode: 'open' } },
  },
];
`;
  const layers = {
    backend: { module: './a', files: [], commands: ['stoneos.{{APP_SHORT}}.record-review'] },
    data: { module: './b', files: [], commands: [] },
  };

  test('names the commands of the layers the app does not keep', () => {
    const values = { APP_SHORT: 'hub' };

    assert.deepEqual(droppedLayerCommands(layers, false, values), ['stoneos.hub.record-review']);
    assert.deepEqual(droppedLayerCommands(layers, true, values), []);
    assert.deepEqual(droppedLayerCommands({ backend: { files: [] }, data: { files: [] } }, false, values), []);
    assert.deepEqual(droppedLayerCommands(null, false, values), []);
  });

  test('removes whole entries by id, leaving the rest and the comments as they were', () => {
    const middle = removeCommandEntries(COMMANDS, ['stoneos.hub.record-review']);
    const last = removeCommandEntries(COMMANDS, ['stoneos.hub.record-open', 'stoneos.hub.missing']);
    const exported = (source) => evaluate(source.replace('export default', 'module.exports ='));

    assert.deepEqual(middle.removed, ['stoneos.hub.record-review']);
    assert.deepEqual(
      exported(middle.source).map((command) => command.id),
      ['stoneos.hub.open', 'stoneos.hub.record-open'],
    );
    assert.ok(middle.source.startsWith("// Commands, with a comment that names 'stoneos.hub.record-review'."));
    assert.deepEqual(last.removed, ['stoneos.hub.record-open']);
    assert.deepEqual(
      exported(last.source).map((command) => command.id),
      ['stoneos.hub.open', 'stoneos.hub.record-review'],
    );
    assert.equal(removeCommandEntries(COMMANDS, []).source, COMMANDS);
    assert.throws(() => removeCommandEntries('module.exports = [];', ['x']), /array literal/);
  });
});

describe('definition.js without backend', () => {
  test('removes a backend property that only holds the namespace', () => {
    const source = `module.exports = {
  slug: 'stoneos-x',
  // Backend of the app
  backend: {
    namespace: 'stoneos-x',
  },
  manifest: { backend: { namespace: 'kept' } },
};
`;
    const result = removeBackendNamespace(source);
    assert.equal(result.removedWholeProperty, true);
    assert.doesNotMatch(result.source, /Backend of the app/);
    const exported = evaluate(result.source);
    assert.equal(exported.backend, undefined);
    assert.deepEqual(exported.manifest, { backend: { namespace: 'kept' } });
  });

  test('keeps other backend keys and handles the one-line form', () => {
    const withExtra = evaluate(
      removeBackendNamespace("module.exports = {\n  backend: { namespace: 'x', data_store: true },\n};\n").source,
    );
    assert.deepEqual(withExtra.backend, { data_store: true });

    const oneLine = evaluate(
      removeBackendNamespace("module.exports = {\n  backend: { namespace: 'x' },\n  name: 'y',\n};\n").source,
    );
    assert.deepEqual(oneLine, { name: 'y' });

    const untouched = removeBackendNamespace("module.exports = { name: 'y' };\n");
    assert.equal(untouched.changed, false);
  });
});

describe('definition.js catalog price', () => {
  const pricing = { model: 'free', basis: 'paid', terms: "Paga por sede (el chef's plan)" };

  test('replaces the pricing property in place, one key per line', () => {
    const source =
      "module.exports = {\n  slug: 'stoneos-x',\n  pricing: { model: 'free' },\n  // Store listing\n  store: { pricing: 'kept' },\n};\n";
    const result = setDefinitionPricing(source, pricing);
    assert.equal(result.changed, true);
    assert.match(
      result.source,
      /\n {2}pricing: \{\n {4}model: 'free',\n {4}basis: 'paid',\n {4}terms: 'Paga por sede \(el chef\u2019s plan\)',\n {2}\},\n {2}\/\/ Store listing\n/,
    );
    assert.deepEqual(evaluate(result.source), {
      slug: 'stoneos-x',
      pricing: { model: 'free', basis: 'paid', terms: 'Paga por sede (el chef\u2019s plan)' },
      store: { pricing: 'kept' },
    });
  });

  test('answers unchanged without a pricing property and refuses one that shares its line', () => {
    assert.equal(setDefinitionPricing("module.exports = {\n  slug: 'x',\n};\n", pricing).changed, false);
    assert.throws(
      () => setDefinitionPricing("module.exports = { slug: 'x', pricing: { model: 'free' } };\n", pricing),
      /own line/,
    );
  });
});
