import fs from 'node:fs';
import path from 'node:path';

import {
  applyTree,
  ERROR_CODES,
  hexToHsl,
  hslToRgb,
  importGenerator,
  loadCollection,
  LoomError,
  parseSource,
  readGeneratorSchema,
  rgbToHex,
  rgbToHsl,
  validateOptions,
  VirtualTree,
  walkAst,
} from '@link-loom/devkit';
import { addCopy, copyTreeAt, within } from '@link-loom/react-generators/src/generators/shared/project.js';
import { entityNames } from '@link-loom/react-generators/src/generators/entity/naming.js';

import { validateDecisions } from './decisions.js';
import { openRepo } from './source.js';
import { findTexts, readTextsFromCopy } from './texts.js';
import {
  namesRead,
  pruneUnused,
  rewriteImports,
  rewriteLinks,
  rewriteOutletContext,
  specifierOf,
} from './transform.js';
import { linkedStylesheets } from './stylesheets.js';
import {
  definedVariablesOf,
  framePaddingOf,
  legacyFrameStylesheet,
  missingVariablesOf,
  usedVariablesOf,
} from './frame.js';
import { targetOf, testPathOf } from './targets.js';
import { kebabCase } from './naming.js';
import { mergeTheme, withLegacyPalette } from './theme.js';
import {
  colorsToTokens,
  darkVariantOf,
  exportedConstants,
  hexAlphaToColorMix,
  legacyColorsStylesheet,
  paletteOf,
  toThemeTokens,
  withLegacyColors,
} from './colors.js';

const COLOR_HELPERS = Object.freeze({ hexToHsl, hslToRgb, rgbToHex, rgbToHsl });

// Files a module imports by a relative path that are not code: `import "./prism.css"`, `import logo from "./a.svg"`.
const ASSET_IMPORT =
  /(?:import\s+(?:[\w{}\s,*]+\s+from\s+)?|require\()\s*["'](\.{1,2}\/[^"']+\.(?:css|scss|sass|less|svg|png|jpe?g|gif|webp|json|woff2?|ttf))["']/g;
const relativeAssetImports = (source) => [...new Set([...source.matchAll(ASSET_IMPORT)].map((match) => match[1]))];

const COLLECTION_DIR = path.dirname(
  new URL(import.meta.resolve('@link-loom/react-generators/collection.json')).pathname,
);

const generatorOf = async (id) => {
  const generator = loadCollection(COLLECTION_DIR).generators[id];
  return { schema: readGeneratorSchema(generator), run: await importGenerator(generator) };
};

const exportsDefault = (source) => /\bexport\s+default\b/.test(source);

// What a sidebar row of the decisions passes on to `add nav-item`.
const NAV_FIELDS = [
  'id',
  'labelEn',
  'labelEs',
  'labelZh',
  'icon',
  'before',
  'sectionEn',
  'sectionEs',
  'sectionZh',
  'group',
  'groupEn',
  'groupEs',
  'groupZh',
  'groupIcon',
];

/**
 * One route module per carried-over page, the way `add page` writes them: under the app's base route, or, for a page
 * outside it, at the root inside its `layout` (LayoutAuth for the sign-in pages' layout).
 */
// A route gate of the old frame (an admin-only layout), carried: `{ name, target }`.
const guardImport = (guard) => (guard ? `\nimport ${guard.name} from "${specifierOf(guard.target)}";` : '');

const routeModule = ({ name, target, paths, layout = null, guard = null }) => {
  const page = `${name}Page`;
  const routes = paths.map((routePath) => `<Route path="${routePath}" element={<${page} />} />`);
  const layoutImport = layout ? `\nimport ${layout} from "@layouts/${layout}";` : '';
  const wrapper = layout || guard?.name;
  const body = wrapper
    ? `  return (\n    <Route element={<${wrapper} />}>\n      ${routes.join('\n      ')}\n    </Route>\n  );`
    : routes.length === 1
      ? `  return ${routes[0]};`
      : `  return (\n    <>\n      ${routes.join('\n      ')}\n    </>\n  );`;
  return `import { lazy } from "react";\nimport { Route } from "react-router-dom";${layoutImport}${guardImport(guard)}\n\nconst ${page} = lazy(() => import("${specifierOf(target)}"));\n\nexport default function ${name}Routes() {\n${body}\n}\n`;
};

/** The routes of a carried layout page: its own path, its index redirect and its child pages, rendered in its Outlet. */
const nestedRouteModule = ({ name, target, path: layoutPath, index, children, guard = null }) => {
  const layout = `${name}Page`;
  const childNames = children.map((child) => `${path.basename(child.target, '.page.jsx')}Page`);
  const imports = [
    `const ${layout} = lazy(() => import("${specifierOf(target)}"));`,
    ...[
      ...new Set(
        children.map((child, at) => `const ${childNames[at]} = lazy(() => import("${specifierOf(child.target)}"));`),
      ),
    ],
  ];
  const routes = [
    ...(index ? [`<Route index element={<Navigate to="${index}" replace />} />`] : []),
    ...children.map((child, at) => `<Route path="${child.path}" element={<${childNames[at]} />} />`),
  ];
  const tree = `<Route path="${layoutPath}" element={<${layout} />}>\n      ${routes.join('\n      ')}\n    </Route>`;
  const gated = guard
    ? `<Route element={<${guard.name} />}>\n      ${tree.replace(/\n/g, '\n  ')}\n    </Route>`
    : tree;
  return `import { lazy } from "react";\nimport { ${index ? 'Navigate, ' : ''}Route } from "react-router-dom";${guardImport(guard)}\n\n${imports.join('\n')}\n\nexport default function ${name}Routes() {\n  return (\n    ${gated}\n  );\n}\n`;
};

/** A first test for code that had none: it loads and exports what it says. Deeper tests are pending work. */
const smokeTest = (target, source) => {
  const exported =
    /export\s+default\s+(?:function|class)\s+(\w+)/.exec(source)?.[1] || /export\s+default\s+(\w+)/.exec(source)?.[1];
  const named = /export\s+(?:const|function|class)\s+(\w+)/.exec(source)?.[1];
  const subject = exported ? `${exported}` : named;
  const imported = exported
    ? `import ${exported} from "${specifierOf(target)}";`
    : `import { ${named} } from "${specifierOf(target)}";`;
  return subject
    ? `${imported}\n\n// Carried over by link-loom migrate: replace with tests of its behaviour.\ndescribe("${subject}", () => {\n  it("loads", () => {\n    expect(${subject}).toBeDefined();\n  });\n});\n`
    : `import * as module from "${specifierOf(target)}";\n\n// Carried over by link-loom migrate: replace with tests of its behaviour.\ndescribe("${path.basename(target)}", () => {\n  it("loads", () => {\n    expect(module).toBeDefined();\n  });\n});\n`;
};

const relativePath = (basePath, routePath) => routePath.replace(new RegExp(`^${basePath}/?`), '') || '/';

// The files under src/components a source imports, by alias or relative path, as paths in the tree.
const componentImportsOf = (file, source) =>
  [...source.matchAll(/from\s+["']([^"']+)["']/g)]
    .map((match) => match[1])
    .map((specifier) => {
      if (specifier.startsWith('@components/')) return `src/components/${specifier.slice('@components/'.length)}`;
      if (specifier.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      return null;
    })
    .filter((target) => target && target.startsWith('src/components/'));

/**
 * Removes the new project's components that only replaced files used (and what only those used), with their tests:
 * a file is an orphan when no other source of the project imports it.
 */
const sweepOrphans = (tree, candidates, carried) => {
  const written = () =>
    tree
      .changes()
      .filter((change) => change.action !== 'delete' && /^src\/.*\.jsx?$/.test(change.path))
      .map((change) => change.path);
  const fileOf = (target) => [`${target}.jsx`, `${target}.js`, target].find((file) => tree.exists(file));
  const removed = [];
  let queue = [...new Set(candidates)];
  while (queue.length) {
    const next = [];
    for (const target of queue) {
      const file = fileOf(target);
      // A carried legacy file at that place stays: the legacy app decided it.
      if (!file || carried.has(file)) continue;
      const stem = target.replace(/\.jsx?$/, '');
      const usedBy = written().filter(
        (other) =>
          other !== file &&
          componentImportsOf(other, tree.read(other, 'utf8')).some((to) => to.replace(/\.jsx?$/, '') === stem),
      );
      if (usedBy.length) continue;
      next.push(...componentImportsOf(file, tree.read(file, 'utf8')));
      const test = testPathOf(file);
      tree.delete(file);
      if (test && tree.exists(test)) tree.delete(test);
      removed.push(file);
    }
    queue = [...new Set(next)];
  }
  return removed;
};

// The old frame's outlet context, given by the new frame: the page name sets the page meta, `isAdmin` was always true.
// The frame also says the page loaded, for the carried pages that never did: else the boot screen stays over them.
const legacyFrameOutlet = (names) => `import { useMemo } from "react";
import { Outlet } from "react-router-dom";
import { OnPageLoaded, usePageMetaActions } from "@link-loom/react-sdk";

/**
 * The outlet the legacy frame rendered, with the context it gave its pages${names.length ? ` (${names.join(', ')})` : ''}.
 * \`setPageName\` names the page in the new frame; \`context\` adds what the app gives besides. Not every carried page
 * says it loaded, so the frame says it for them.
 */
export default function LegacyFrameOutlet({ context = null }) {
  const pageMeta = usePageMetaActions();
  const frame = useMemo(
    () => ({
${names
  .map((name) =>
    name === 'setPageName'
      ? '      setPageName: (title) => pageMeta?.setMeta({ title, breadcrumb: [{ label: title }] }),'
      : name === 'isAdmin'
        ? '      isAdmin: true,'
        : `      ${name}: undefined,`,
  )
  .map((line) => `${line}\n`)
  .join('')}      ...context,
    }),
    [pageMeta, context]
  );

  return (
    <>
      <Outlet context={frame} />
      <OnPageLoaded />
    </>
  );
}
`;

const LEGACY_FRAME_OUTLET_TEST = `import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useOutletContext } from "react-router-dom";

import LegacyFrameOutlet from "@components/layouts/legacy-frame/LegacyFrameOutlet.component";

function Page() {
  const { isAdmin, extra } = useOutletContext();
  return <p>{\`\${isAdmin}-\${extra}\`}</p>;
}

describe("LegacyFrameOutlet", () => {
  it("gives the pages the old frame's context, with what the app adds", () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route element={<LegacyFrameOutlet context={{ extra: "kept" }} />}>
            <Route index element={<Page />} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText(/-kept$/)).toBeTruthy();
  });
});
`;

/**
 * Builds the new project from a legacy app and its finished decisions, in a new folder; the legacy repo is only read.
 * It creates the webapp (`create webapp` with the project decisions), carries every file decided `move` to its place
 * with its texts read from the dictionaries, its imports pointed at the new layout and the legacy outlet context
 * replaced, mounts the pages on their routes, adds the sidebar rows, merges the legacy theme, copies the public files
 * the code uses, writes a first test for each carried file, and returns what is left for a person or an agent. A dry
 * run answers the same plan and writes nothing.
 */
export const applyMigration = async ({ decisions, outDir, dryRun = false }) => {
  validateDecisions(decisions);
  const repo = openRepo(decisions.source);
  const target = path.resolve(outDir);
  if (fs.existsSync(target) && fs.readdirSync(target).some((entry) => !entry.startsWith('.'))) {
    throw new LoomError(ERROR_CODES.targetExists, `The target folder is not empty: ${outDir}`, { path: outDir });
  }

  if (!dryRun) fs.mkdirSync(target, { recursive: true });
  const tree = new VirtualTree({ root: target });
  const webapp = await generatorOf('webapp');
  const project = validateOptions(webapp.schema, { ...decisions.project, directory: '.' });
  const created = await webapp.run(tree, project);
  const files = within(tree, '');
  const pending = [];

  // Entities rebuilt with the kit (`add entity`), in place of the legacy lists and records decided `discard`. When a
  // legacy sidebar row opens the entity's list, that row keeps its place and the entity adds no row of its own.
  const entity = await generatorOf('entity');
  const basePath = JSON.parse(tree.read('loom.json', 'utf8')).basePath;
  const rowPaths = new Set(
    (decisions.navigation || [])
      .filter((row) => row.labelEn && !row.skip)
      .map((row) => `/${relativePath(basePath, row.to).replace(/^\//, '')}`),
  );
  for (const input of decisions.entities || []) {
    const options = validateOptions(entity.schema, input);
    const listed = rowPaths.has(entityNames(options).listPath);
    await entity.run(tree, listed ? { ...options, navigation: false } : options, {
      project: JSON.parse(tree.read('loom.json', 'utf8')),
      directory: '',
    });
  }

  // Where every carried file goes, and which barrels map names to files.
  const moved = decisions.files.filter((decision) => decision.action === 'move');
  const targets = new Map(moved.map((decision) => [decision.file, targetOf(decision, repo.read(decision.file))]));
  const legacyOf = new Map([...targets].map(([from, to]) => [to, from]));
  const taken = [...targets.values()].filter((file, index, list) => list.indexOf(file) !== index);
  // A decision with `replaces` takes the place of the new project's own file there (the legacy page wins).
  const replacing = new Set(
    moved.filter((decision) => decision.replaces).map((decision) => targets.get(decision.file)),
  );
  const collisions = [...targets.entries()].filter(
    ([, file]) => file !== 'src/constants/theme.js' && tree.exists(file) && !replacing.has(file),
  );
  // A replaced page is already routed by the new project: the legacy page answers at those addresses.
  const routedByProject = new Set([...replacing].filter((file) => file.startsWith('src/pages/') && tree.exists(file)));
  // The new project's files a replaced one imports: those only it used go too (swept once everything is written).
  const replacedImports = [...replacing]
    .filter((file) => tree.exists(file))
    .flatMap((file) => componentImportsOf(file, tree.read(file, 'utf8')));
  for (const file of replacing) {
    // The template's file and its test go; the legacy one gets its own first test like any carried file.
    const test = testPathOf(file);
    if (tree.exists(file)) tree.delete(file);
    if (test && tree.exists(test)) tree.delete(test);
  }
  if (taken.length || collisions.length) {
    throw new LoomError(
      ERROR_CODES.validation,
      'Two files would land in the same place, or on a file the new project already has',
      {
        problems: [
          ...taken.map((file) => ({ field: 'files', message: `two decisions write ${file}: give one another name` })),
          ...collisions.map(([from, file]) => ({
            field: 'files',
            message: `${from} would replace ${file} of the new project: give it another ${
              file.startsWith('src/services/') ? '`entity`' : '`name`'
            } in its decision, or discard it`,
          })),
        ],
      },
    );
  }

  // What a barrel (an index.js the migration leaves behind) exports, by name: the file that defines each.
  const barrelOf = (barrel) => {
    const program = repo.ast(barrel)?.program.body || [];
    const lazy = {};
    const imported = {};
    for (const statement of program) {
      if (statement.type === 'ImportDeclaration') {
        statement.specifiers.forEach(
          (specifier) => (imported[specifier.local.name] = repo.resolve(barrel, statement.source.value)),
        );
      }

      walkAst(statement, (node) => {
        if (node.type !== 'VariableDeclarator') return;
        walkAst(node.init, (inner) => {
          if (
            inner.type === 'CallExpression' &&
            inner.callee.type === 'Import' &&
            inner.arguments[0]?.type === 'StringLiteral'
          ) {
            lazy[node.id.name] = repo.resolve(barrel, inner.arguments[0].value);
          }
        });
      });
    }

    const names = { ...lazy };
    for (const statement of program.filter((item) => item.type === 'ExportNamedDeclaration')) {
      for (const specifier of statement.specifiers || []) {
        const local = specifier.local?.name;
        names[specifier.exported.name] = statement.source
          ? repo.resolve(barrel, statement.source.value)
          : (imported[local] ?? lazy[local] ?? names[specifier.exported.name]);
      }
    }

    return names;
  };

  // A barrel that only re-exports one package (`export * from "@acme/sdk"`): its imports go to the package itself.
  const packageBarrelOf = (barrel) => {
    const program = repo.ast(barrel)?.program.body || [];
    const sources = program.map((statement) =>
      statement.type === 'ExportAllDeclaration' && !repo.resolve(barrel, statement.source.value)
        ? statement.source.value
        : null,
    );
    return program.length && sources.every(Boolean) && new Set(sources).size === 1 ? sources[0] : null;
  };

  // The one package a barrel re-exports whole (`export * from "@acme/sdk"`) next to its own exports, if any.
  const starPackageOf = (barrel) => {
    const program = repo.ast(barrel)?.program.body || [];
    const packages = new Set(
      program
        .filter(
          (statement) => statement.type === 'ExportAllDeclaration' && !repo.resolve(barrel, statement.source.value),
        )
        .map((statement) => statement.source.value),
    );
    return packages.size === 1 ? [...packages][0] : null;
  };

  const resolverFor = (file) => (specifier) => {
    const resolved = repo.resolve(file, specifier);
    if (!resolved) return undefined;
    if (targets.has(resolved)) return targets.get(resolved);
    const discarded = decisions.files.find((decision) => decision.file === resolved);
    const packageName = discarded?.action === 'discard' ? packageBarrelOf(resolved) : null;
    if (packageName) return { package: packageName };
    if (/\/index\.jsx?$/.test(resolved) && discarded?.action === 'discard') {
      const names = Object.fromEntries(
        Object.entries(barrelOf(resolved))
          .map(([name, defining]) => [name, targets.get(defining)])
          .filter(([, moved]) => moved),
      );
      // A barrel that re-exports one package next to its own files: the other names come from the package.
      const starPackage = starPackageOf(resolved);
      return starPackage ? { ...names, '*': { package: starPackage } } : names;
    }

    return null;
  };

  // Texts: only the ones with a key and every language of the project are moved into the dictionaries.
  const locales = decisions.project?.locales?.length ? decisions.project.locales : ['en', 'es'];
  const complete = (text) => Boolean(text.key) && locales.every((locale) => Boolean(text[locale]));
  const textsByFile = new Map();
  for (const text of decisions.texts || []) {
    if (!complete(text)) continue;
    if (!textsByFile.has(text.file)) textsByFile.set(text.file, {});
    textsByFile.get(text.file)[text.start] = text;
  }

  let movedTexts = 0;

  const leftTexts = (decisions.texts || []).filter((text) => targets.has(text.file) && !complete(text));
  if (leftTexts.length)
    pending.push(
      `${leftTexts.length} texts still written in components (no key, or a language missing of ${locales.join(', ')}): \`link-loom check\` lists them`,
    );

  const legacyColors = {};
  const carriedSources = [];
  const broken = [];
  for (const decision of moved) {
    const to = targets.get(decision.file);
    let source = repo.read(decision.file);
    const decided = textsByFile.get(decision.file) || {};
    const found = new Set(findTexts(source, decision.file).map((text) => String(text.start)));
    pending.push(
      ...Object.entries(decided)
        .filter(([start]) => !found.has(start))
        .map(
          ([start, text]) =>
            `${decision.file}: no text at offset ${start} ("${text.text}"); only the texts analyze lists move into the dictionaries`,
        ),
    );
    const read = readTextsFromCopy(
      source,
      Object.fromEntries(Object.entries(decided).map(([start, text]) => [start, text.key])),
      { file: decision.file },
    );
    source = read.source;
    for (const start of read.rewritten) {
      addCopy(
        files,
        copyTreeAt(decided[start].key, Object.fromEntries(locales.map((locale) => [locale, decided[start][locale]]))),
      );
    }
    movedTexts += read.rewritten.length;
    pending.push(
      ...read.left.map(
        (text) =>
          `${decision.file}:${text.line}: "${text.text}" is outside every function; it stays written in the code`,
      ),
    );
    const outlet = rewriteOutletContext(source, decision.file, decisions.outletContext);
    const imports = rewriteImports(outlet.source, decision.file, {
      targetOf: resolverFor(decision.file),
      exportsDefault: (file) => exportsDefault(repo.read(legacyOf.get(file))),
    });
    pending.push(...outlet.notes, ...imports.notes);

    if (to === 'src/constants/theme.js') {
      // The legacy theme's own literals become legacy colour tokens and its palette reads follow the theme, so the
      // objects it carries over (tones, badges, section colours) repaint in dark too.
      const tokenized = colorsToTokens(imports.source, to, { importTokens: false });
      Object.assign(legacyColors, tokenized.colors);
      const merged = mergeTheme(files.read(to, 'utf8'), toThemeTokens(tokenized.source, to, { importTokens: false }));
      const palette = withLegacyPalette(merged.source, imports.source);
      files.overwrite(to, palette.source);
      pending.push(...merged.notes);
      if (palette.kept.length)
        pending.push(`src/constants/theme.js: the light palette keeps the legacy ${palette.kept.join(', ')}`);
      continue;
    }

    const linked = rewriteLinks(imports.source, decision.file, decisions.links);
    const pruned = pruneUnused(toThemeTokens(linked, decision.file), decision.file);
    const unresolved = namesRead(
      pruned,
      decision.file,
      imports.missing.map((entry) => entry.name),
    );
    broken.push(
      ...imports.missing
        .filter((entry) => unresolved.includes(entry.name))
        .map((entry) => ({
          field: 'files',
          message: `${decision.file} uses ${entry.name} from ${entry.from}, which is not carried over: move the file that defines it, or discard ${decision.file}`,
        })),
    );
    const colored = colorsToTokens(pruned, to);
    Object.assign(legacyColors, colored.colors);
    files.create(to, colored.source);
    carriedSources.push(to);
    // Stylesheets, images and data a component imports by a relative path travel with it, to the same place.
    for (const specifier of relativeAssetImports(colored.source)) {
      const from = path.join(decisions.source, path.dirname(decision.file), specifier);
      const assetTarget = path.posix.normalize(path.posix.join(path.posix.dirname(to), specifier));
      if (fs.existsSync(from) && !files.exists(assetTarget)) files.create(assetTarget, fs.readFileSync(from));
    }
    const test = testPathOf(to);
    if (test && !files.exists(test)) files.create(test, smokeTest(to, colored.source));
  }

  if (broken.length) {
    throw new LoomError(ERROR_CODES.validation, 'Carried code uses names whose files are not carried over', {
      problems: broken,
    });
  }

  if (Object.keys(legacyColors).length) {
    const theme = files.read('src/constants/theme.js', 'utf8');
    const palettes = { light: paletteOf(theme, 'THEME_COLORS'), dark: paletteOf(theme, 'THEME_COLORS_DARK') };
    const changesInDark = (color) => darkVariantOf(color, palettes, COLOR_HELPERS) !== color;
    files.overwrite('src/constants/theme.js', withLegacyColors(theme, legacyColors, { changesInDark }));
    files.create('src/styles/legacy-colors.css', legacyColorsStylesheet(legacyColors, palettes, COLOR_HELPERS));
    const styles = files.read('src/styles/index.css', 'utf8');
    if (styles !== null && !styles.includes('legacy-colors.css')) {
      const lastImport = [...styles.matchAll(/^@import [^;]+;\n/gm)].at(-1);
      const at = lastImport ? lastImport.index + lastImport[0].length : 0;
      files.overwrite(
        'src/styles/index.css',
        `${styles.slice(0, at)}@import "./legacy-colors.css";\n${styles.slice(at)}`,
      );
    }

    pending.push(
      `${Object.keys(legacyColors).length} colours the legacy code used outside its theme are in LEGACY_COLORS (src/constants/theme.js), with a dark value each in src/styles/legacy-colors.css: review the dark ones, then fold them into the palette`,
    );
  }

  // A hex alpha glued to a colour (`${color}1a`) does not work once colours are CSS variables: use color-mix.
  const themeObjects = exportedConstants(files.read('src/constants/theme.js', 'utf8'));
  for (const file of carriedSources) {
    const source = files.read(file, 'utf8');
    const mixed = hexAlphaToColorMix(source, file, themeObjects);
    if (mixed !== source) files.overwrite(file, mixed);
  }

  // Packages the carried code imports that the new project lacks, at the version the legacy app had installed.
  const legacyPackage = JSON.parse(fs.readFileSync(path.join(decisions.source, 'package.json'), 'utf8'));
  const lockFile = path.join(decisions.source, 'package-lock.json');
  const installed = fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, 'utf8')).packages || {} : {};
  const legacyVersions = { ...legacyPackage.devDependencies, ...legacyPackage.dependencies };
  const versionOf = (name) => installed[`node_modules/${name}`]?.version || legacyVersions[name];
  const packageJson = JSON.parse(files.read('package.json', 'utf8'));
  const present = { ...packageJson.dependencies, ...packageJson.devDependencies };
  const packageOf = (specifier) =>
    specifier
      .split('/')
      .slice(0, specifier.startsWith('@') ? 2 : 1)
      .join('/');
  const imported = new Set(
    [...targets.values()]
      .filter((file) => files.exists(file) && /\.jsx?$/.test(file))
      .flatMap((file) => {
        const specifiers = [];
        walkAst(parseSource(files.read(file, 'utf8'), file), (node) => {
          if (node.type === 'ImportDeclaration') specifiers.push(node.source.value);
          if (
            node.type === 'CallExpression' &&
            node.callee.type === 'Import' &&
            node.arguments[0]?.type === 'StringLiteral'
          ) {
            specifiers.push(node.arguments[0].value);
          }
        });
        return specifiers;
      })
      .filter((specifier) => !specifier.startsWith('.') && !specifier.startsWith('node:'))
      .map(packageOf)
      .filter(
        (name) =>
          !/^@(components|pages|layouts|routes|services|hooks|constants|i18n|utils|app-config)$/.test(
            name.split('/')[0],
          ),
      ),
  );
  const added = [...imported].filter((name) => !present[name] && versionOf(name)).sort();
  if (added.length) {
    packageJson.dependencies = Object.fromEntries(
      Object.entries({
        ...packageJson.dependencies,
        ...Object.fromEntries(added.map((name) => [name, versionOf(name)])),
      }).sort(([left], [right]) => left.localeCompare(right)),
    );
    files.overwrite('package.json', `${JSON.stringify(packageJson, null, 2)}\n`);
    pending.push(
      `The carried code imports ${added.join(', ')}, added at the versions the legacy app had installed: move it to the kit where it can`,
    );
  }

  // What the kit leaves to the app (its peer dependencies) and the new project does not declare resolves to the newest
  // release, which may break the carried code (DataGrid 7 → 8). It stays at the version the legacy app ran.
  const declared = { ...packageJson.dependencies, ...packageJson.devDependencies };
  const requiredPeersOf = (name) => {
    const entry = installed[`node_modules/${name}`] || {};
    return Object.keys(entry.peerDependencies || {}).filter((peer) => !entry.peerDependenciesMeta?.[peer]?.optional);
  };
  const peersKept = [...new Set(Object.keys(packageJson.dependencies || {}).flatMap(requiredPeersOf))]
    .filter((name) => !declared[name] && installed[`node_modules/${name}`]?.version)
    .sort();
  if (peersKept.length) {
    packageJson.dependencies = Object.fromEntries(
      Object.entries({
        ...packageJson.dependencies,
        ...Object.fromEntries(peersKept.map((name) => [name, installed[`node_modules/${name}`].version])),
      }).sort(([left], [right]) => left.localeCompare(right)),
    );
    files.overwrite('package.json', `${JSON.stringify(packageJson, null, 2)}\n`);
    pending.push(
      `The kit's peer dependencies ${peersKept.join(', ')} stay at the versions the legacy app ran: update them with the carried code that uses them`,
    );
  }

  // ESM-only packages (react-markdown and its family, ogl) do not load under Jest's CommonJS: tests get a stub of each.
  const esmOnly = [...imported].filter((name) => {
    const manifestFile = path.join(decisions.source, 'node_modules', name, 'package.json');
    if (!fs.existsSync(manifestFile)) return false;
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    const exportsText = JSON.stringify(manifest.exports || {});
    if (/"require"/.test(exportsText)) return false;
    // What Jest would load (`main`, else the default export) is ESM when it is written with import/export
    // (ogl, react-markdown); a `main` built as CommonJS loads fine whatever `type` says (the SDKs).
    const exported = manifest.exports?.['.']?.default ?? manifest.exports?.['.'] ?? manifest.exports;
    const entry = manifest.main || (typeof exported === 'string' ? exported : null) || 'index.js';
    const entryFile = path.join(path.dirname(manifestFile), entry);
    if (!fs.existsSync(entryFile)) return Boolean(manifest.module) && !manifest.main;
    const entrySource = fs.readFileSync(entryFile, 'utf8');
    const commonJs =
      /^\s*['"]use strict['"]/.test(entrySource) || /\bmodule\.exports\b|\bexports\.\w+\s*=/.test(entrySource);
    return !commonJs && /^\s*(import|export)\s/m.test(entrySource);
  });
  const jestConfig = files.read('jest.config.js', 'utf8');
  if (esmOnly.length && jestConfig !== null) {
    const stub = 'tests/support/esm-package.stub.js';
    if (!files.exists(stub)) {
      files.create(
        stub,
        '// What an ESM-only package (react-markdown, remark-gfm…) is under Jest: a component that renders its children.\nexport default function EsmPackageStub(props) {\n  return props?.children ?? null;\n}\n',
      );
    }

    const entries = esmOnly
      .sort()
      .map((name) => `    "^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$": "<rootDir>/${stub}",`)
      .join('\n');
    files.overwrite('jest.config.js', jestConfig.replace(/(moduleNameMapper:\s*\{\n)/, `$1${entries}\n`));
    pending.push(
      `${esmOnly.join(', ')} ${esmOnly.length > 1 ? 'are' : 'is'} ESM-only: Jest loads a stub of ${esmOnly.length > 1 ? 'each' : 'it'} (jest.config.js)`,
    );
  }

  const unknown = [...imported].filter((name) => !present[name] && !versionOf(name));
  if (unknown.length) pending.push(`The carried code imports ${unknown.join(', ')}, which neither app declares`);

  // Routes: one module per page, its paths relative to the app's base route.
  const manifest = JSON.parse(tree.read('loom.json', 'utf8'));
  const pages = moved.filter((decision) => decision.kind === 'page');
  // Routes inside a carried layout page are written as its children, with the layout's own redirect.
  const layoutsByFile = new Map();
  for (const route of (decisions.routes || []).filter((candidate) => candidate.parent && targets.has(candidate.file))) {
    const layout = layoutsByFile.get(route.parent.file) || { ...route.parent, children: [] };
    layout.children.push(route);
    layoutsByFile.set(route.parent.file, layout);
  }

  const nestedChildren = new Set(
    [...layoutsByFile.values()].flatMap((layout) => layout.children.map((route) => route.file)),
  );
  // The carried gate a route renders under (an admin-only layout of the old frame), if any.
  const guardOf = (routes) => {
    const file = routes.find((route) => route.guard)?.guard.file;
    const target = file && targets.get(file);
    if (file && !target) pending.push(`${file}: a route gate that was not carried; its routes are open to everyone`);
    return target ? { name: path.basename(target).replace(/\.(component\.)?jsx?$/, ''), target } : null;
  };

  for (const layout of layoutsByFile.values()) {
    const layoutTarget = targets.get(layout.file);
    const layoutDecision = moved.find((decision) => decision.file === layout.file);
    if (!layoutTarget || layoutDecision?.kind !== 'page') {
      pending.push(
        `${layout.file}: the layout of ${layout.children.length} routes was not carried as a page; its routes have no frame`,
      );
      continue;
    }

    const name = path.basename(layoutTarget, '.page.jsx');
    files.create(
      `src/routes/domains/${layoutDecision.domain}/${kebabCase(name)}.routes.jsx`,
      nestedRouteModule({
        name,
        target: layoutTarget,
        path: relativePath(basePath, layout.path),
        index: layout.index,
        children: layout.children.map((route) => ({
          target: targets.get(route.file),
          path: route.path.slice(layout.path.length).replace(/^\//, ''),
        })),
        guard: guardOf(layout.children),
      }),
    );
  }

  for (const page of pages.filter((candidate) => !layoutsByFile.has(candidate.file))) {
    if (routedByProject.has(targets.get(page.file))) continue;
    const paths = (decisions.routes || [])
      .filter((route) => route.file === page.file && !(route.parent && nestedChildren.has(route.file)))
      .map((route) => relativePath(basePath, route.path));
    if (!paths.length && nestedChildren.has(page.file)) continue;
    if (!paths.length) {
      pending.push(`${page.file}: no route renders it; it was carried over without one`);
      continue;
    }

    const pageTarget = targets.get(page.file);
    const name = path.basename(pageTarget, '.page.jsx');
    // A page outside the app's base route (a sign-in-layout page of its own) is mounted at the root, in its layout.
    const outside = paths.filter((routePath) => routePath.startsWith('/'));
    const inside = paths.filter((routePath) => !routePath.startsWith('/'));
    if (outside.length) {
      const auth = (decisions.routes || []).some(
        (route) => route.file === page.file && /auth/i.test(route.layout || ''),
      );
      files.create(
        `src/routes/root/${kebabCase(name)}.routes.jsx`,
        routeModule({ name, target: pageTarget, paths: outside, layout: auth ? 'LayoutAuth' : null }),
      );
    }

    if (!inside.length) continue;
    const guard = guardOf((decisions.routes || []).filter((route) => route.file === page.file));
    files.create(
      `src/routes/domains/${page.domain}/${kebabCase(name)}.routes.jsx`,
      routeModule({ name, target: pageTarget, paths: inside, guard }),
    );
  }

  // Sidebar rows, after the pages they open.
  const navItem = await generatorOf('nav-item');
  // The new sidebar already titles Advanced settings "Settings": a legacy row under the same title joins it at the end.
  const settingsTitle = /groups:\s*\{[^}]*?settings:\s*"([^"]+)"/.exec(files.read('src/i18n/en.js', 'utf8'))?.[1];
  for (const row of decisions.navigation || []) {
    if (!row.labelEn || row.skip) continue;
    const to = `/${relativePath(basePath, row.to).replace(/^\//, '')}`;
    const joinsSettings = !row.group && settingsTitle && row.sectionEn?.toLowerCase() === settingsTitle.toLowerCase();
    const fields = joinsSettings ? NAV_FIELDS.filter((field) => !field.startsWith('section')) : NAV_FIELDS;
    const given = {
      ...Object.fromEntries(fields.filter((field) => row[field]).map((field) => [field, row[field]])),
      ...(joinsSettings ? { last: true } : {}),
    };
    await navItem.run(
      tree,
      validateOptions(navItem.schema, { id: to.split('/').filter(Boolean).join('-') || 'home', ...given, to }),
      { project: manifest, directory: '' },
    );
    if (!row.labelEs) pending.push(`Sidebar row ${to}: no Spanish label`);
  }

  // Public files the code uses, at the same address.
  for (const asset of decisions.assets || []) {
    if (!asset.keep) continue;
    const source = path.join(decisions.source, 'public', asset.path);
    if (fs.existsSync(source) && !files.exists(`public${asset.path}`))
      files.create(`public${asset.path}`, fs.readFileSync(source));
  }

  // The rest of the legacy public folder at the same addresses: data can point at it (catalog images, integration
  // icons) where no code names the file. The old theme's own folders (scripts, styles, fonts, vendor libs) stay out.
  const publicRoot = path.join(decisions.source, 'public');
  const THEME_FOLDERS = /^\/assets\/(libs|js|css|fonts)\//;
  const walkPublic = (directory) =>
    fs.existsSync(directory)
      ? fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
          const full = path.join(directory, entry.name);
          return entry.isDirectory() ? walkPublic(full) : [full];
        })
      : [];
  for (const full of walkPublic(publicRoot)) {
    const address = `/${path.relative(publicRoot, full).split(path.sep).join('/')}`;
    if (THEME_FOLDERS.test(address) || path.basename(address) === '.DS_Store') continue;
    if (!files.exists(`public${address}`)) files.create(`public${address}`, fs.readFileSync(full));
  }

  // The stylesheets the legacy index.html linked (a licensed theme, as a rule) do not come along: the carried pages
  // lose the base they were drawn on until it is rewritten on the shell (fonts, sizes, the classes they still use).
  const stylesheets = linkedStylesheets(decisions.source);
  if (stylesheets.length) {
    pending.push(
      `The legacy pages were drawn on ${stylesheets.join(', ')}, which is not carried: rewrite in src/styles the base they still need (font, sizes, colours, the theme classes they use)`,
    );
  }

  // Two things of that stylesheet the carried pages cannot do without are written for them in legacy-frame.css: the
  // space the old frame left around every page (the shell leaves it to its own surfaces), and the custom properties
  // their code reads, which the shell does not define and which would draw nothing.
  const legacyCss = stylesheets
    .map((href) => fs.readFileSync(path.join(decisions.source, 'public', href), 'utf8'))
    .join('\n');
  const framePadding = framePaddingOf(legacyCss);
  const legacyVariables = missingVariablesOf({
    used: new Set(
      [...targets.values()]
        .filter((file) => /\.(jsx?|css)$/.test(file))
        .flatMap((file) => [...usedVariablesOf(files.read(file, 'utf8') || '')]),
    ),
    legacy: definedVariablesOf(legacyCss),
    defined: definedVariablesOf(
      tree
        .changes()
        .filter((change) => change.content !== null && change.path.endsWith('.css'))
        .map((change) => String(change.content))
        .join('\n'),
    ),
  });
  if (framePadding || legacyVariables.size) {
    files.create(
      'src/styles/legacy-frame.css',
      legacyFrameStylesheet({ padding: framePadding, variables: legacyVariables }),
    );
    const styles = files.read('src/styles/index.css', 'utf8');
    if (styles !== null && !styles.includes('legacy-frame.css')) {
      const lastImport = [...styles.matchAll(/^@import [^;]+;\n/gm)].at(-1);
      const at = lastImport ? lastImport.index + lastImport[0].length : 0;
      files.overwrite(
        'src/styles/index.css',
        `${styles.slice(0, at)}@import "./legacy-frame.css";\n${styles.slice(at)}`,
      );
    }
  }
  if (legacyVariables.size) {
    pending.push(
      `${legacyVariables.size} properties of the legacy theme the carried code reads (${[...legacyVariables.keys()].join(', ')}) are defined in src/styles/legacy-frame.css with their light value: map them to the palette (THEME_COLORS, --ll-*), then remove them`,
    );
  }

  // The old frame handed its pages a context through <Outlet>: the new frame gives the same names, so carried pages
  // (and the layout pages that pass it on) keep reading them.
  const frameNames = decisions.outletContext || [];
  const silentPages = [...targets.values()].filter(
    (file) => /^src\/pages\/.*\.page\.jsx$/.test(file) && !(files.read(file, 'utf8') || '').includes('OnPageLoaded'),
  );
  const layoutFile = 'src/layouts/LayoutApp.jsx';
  const layout = files.read(layoutFile, 'utf8');
  if ((frameNames.length || silentPages.length) && layout?.includes('<Outlet />')) {
    files.create('src/components/layouts/legacy-frame/LegacyFrameOutlet.component.jsx', legacyFrameOutlet(frameNames));
    files.create('tests/components/layouts/legacy-frame/LegacyFrameOutlet.test.jsx', LEGACY_FRAME_OUTLET_TEST);
    files.overwrite(
      layoutFile,
      layout
        .replace('<Outlet />', '<LegacyFrameOutlet />')
        .replace(
          /import \{ Outlet \} from "react-router-dom";\n/,
          'import LegacyFrameOutlet from "@components/layouts/legacy-frame/LegacyFrameOutlet.component";\n',
        ),
    );
    const open = frameNames.filter((name) => !['setPageName', 'isAdmin'].includes(name));
    if (open.length)
      pending.push(
        `The old frame gave its pages ${open.join(', ')} through <Outlet context>: LegacyFrameOutlet gives them as undefined until the app passes them (its \`context\` prop)`,
      );
  }

  // The new frame mounts the companion (*.sommatic.jsx) of the page on screen. A carried companion is already
  // mounted by its own component, with its props: the frame leaves those alone.
  const extensionFile = 'src/components/layouts/extensions/command-center.extension.jsx';
  const extension = files.read(extensionFile, 'utf8');
  const entryLine =
    'const entry = Object.values(COMPANIONS).find((module) => module.PAGE_METADATA?.path === pathname);';
  const carriedCompanions = [...targets.values()]
    .filter((file) => /^src\/components\/pages\/.*\.sommatic\.jsx$/.test(file))
    .map((file) => `../../${file.slice('src/components/'.length)}`)
    .sort();
  if (carriedCompanions.length && extension?.includes(entryLine)) {
    files.overwrite(
      extensionFile,
      extension
        .replace(
          'const TOP_OFFSET = 70;',
          `// Carried from the legacy app: their own components mount them, with their props.\nconst MOUNTED_BY_THEIR_COMPONENTS = new Set(${JSON.stringify(carriedCompanions, null, 2)});\nconst TOP_OFFSET = 70;`,
        )
        .replace(
          entryLine,
          'const entry = Object.entries(COMPANIONS).find(\n    ([key, module]) => !MOUNTED_BY_THEIR_COMPONENTS.has(key) && module.PAGE_METADATA?.path === pathname\n  )?.[1];',
        ),
    );
  }

  // What the legacy repo kept out of git stays out (its real .env files above all): its .gitignore lines join the new one.
  const legacyIgnoreFile = path.join(decisions.source, '.gitignore');
  const ignore = files.read('.gitignore', 'utf8');
  if (fs.existsSync(legacyIgnoreFile) && ignore !== null) {
    const present = new Set(ignore.split('\n').map((line) => line.trim()));
    const missing = fs
      .readFileSync(legacyIgnoreFile, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line, at, lines) => line && !line.startsWith('#') && !present.has(line) && lines.indexOf(line) === at);
    if (missing.length)
      files.overwrite('.gitignore', `${ignore.trimEnd()}\n\n# Kept from the legacy app\n${missing.join('\n')}\n`);
  }

  const orphans = sweepOrphans(tree, replacedImports, new Set(targets.values()));
  if (orphans.length) pending.push(`Left with the pages they replaced, nothing else used them: ${orphans.join(', ')}`);

  const report = [
    `# Migration of ${decisions.project.name}`,
    '',
    `From \`${decisions.source}\`, by \`link-loom migrate apply\`. The legacy repo was only read.`,
    '',
    `- Rebuilt with the kit: ${(decisions.entities || []).map((input) => `${input.domain}/${input.entity}`).join(', ') || 'no entity'}.`,
    `- Carried over: ${moved.length} files (${pages.length} pages), ${(decisions.navigation || []).filter((row) => row.labelEn && !row.skip).length} sidebar rows, ${movedTexts} texts into the dictionaries.`,
    `- Left behind: ${decisions.files.filter((decision) => decision.action === 'discard').length} files (the old shell, barrels and dead code).`,
    '',
    '## Pending',
    '',
    ...(pending.length ? pending.map((item) => `- ${item}`) : ['- Nothing.']),
    '',
    'Next: `npm install`, `npx link-loom migrate finish` (formats the carried files and lists the lint they still fail), `npm run verify`; `npx link-loom check --json` lists every rule still failing.',
    '',
  ].join('\n');
  files.create('MIGRATION.md', report);
  const carried = [...targets.values()].filter((file) => file !== 'src/constants/theme.js');
  const testsOf = carried.map(testPathOf).filter((test) => test && files.exists(test));
  files.overwrite(
    'loom.json',
    `${JSON.stringify({ ...JSON.parse(files.read('loom.json', 'utf8')), migration: { from: path.basename(decisions.source), carried: [...carried, ...testsOf].sort() } }, null, 2)}\n`,
  );

  if (!dryRun) applyTree(tree);
  return { project: created.project, pending, report, plan: tree.plan() };
};
