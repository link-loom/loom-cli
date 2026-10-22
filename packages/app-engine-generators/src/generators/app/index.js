import fs from 'node:fs';
import path from 'node:path';

import { ERROR_CODES, LoomError, toPosix } from '@link-loom/devkit';

import { loadManifest, resolveAppSpec } from '../../lib/app-spec.js';
import { listFiles, readFileIfExists } from '../../lib/fs-utils.js';
import { formatForRepo, isIgnoredByRepoPrettier, loadRepoPrettier } from '../../lib/prettier.js';
import { addNamespaceEntry, addOfficialAppEntry } from '../../lib/registry-files.js';
import {
  assertCommonJsSyntax,
  buildPlaceholderValues,
  droppedLayerCommands,
  loadScaffoldContract,
  placeholderDrift,
  planTemplateTree,
  removeBackendNamespace,
  removeCommandEntries,
  setDefinitionPricing,
} from '../../lib/template.js';
import { officialAppFolders, resolveWorkspace, withRegistryLock } from '../../lib/workspace.js';

const DEFAULT_STORE_CATEGORY = 'operations';
const ICON_PATH = 'files/icon.svg';
const DEFINITION_FILE = 'definition.js';
const COMMANDS_FILE = 'commands.contribution.mjs';

const isDirectory = (target) => {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
};

// resolveAppSpec reads new-app.mjs's flags; the CLI's input carries the same values in camelCase.
const newAppFlags = (options) => ({
  name: options.name,
  'name-es': options.nameEs,
  suite: options.suite,
  'suite-name': options.suiteName,
  description: options.description,
  'description-es': options.descriptionEs,
  price: options.price,
  'no-backend': options.backend === false,
});

const checkTemplates = (paths, backend) => {
  const missing = [
    path.join(paths.frontendTemplateDir, 'official'),
    path.join(paths.frontendTemplateDir, 'files'),
    ...(backend ? [paths.backendTemplateDir] : []),
  ].filter((dirPath) => !isDirectory(dirPath));

  if (missing.length) {
    throw new LoomError(ERROR_CODES.notAvailable, `Template not found: ${missing.join(', ')}`, {
      next: ['The step-0 templates (stoneos-business-app and app-namespace) must exist first'],
    });
  }
};

const applyCatalogPricing = (text, pricing, warnings) => {
  if (!pricing) {
    return text;
  }

  const result = setDefinitionPricing(text, pricing);
  if (!result.changed) {
    warnings.push(
      `definition.js has no pricing property; add pricing: { model: 'free', basis: '${pricing.basis}', terms: '${pricing.terms}' }`,
    );
  }
  return result.source;
};

const applyBackendNamespace = (text, backend, warnings) => {
  if (backend) {
    if (!/\bnamespace\s*:/.test(text)) {
      warnings.push('definition.js has no backend.namespace; add backend: { namespace: <slug> }');
    }
    return text;
  }

  const result = removeBackendNamespace(text);
  if (!result.changed) {
    warnings.push('definition.js had no backend.namespace to remove');
  }
  return result.source;
};

// Commands only the other data layers can answer leave commands.contribution.mjs.
const applyLayerCommands = (text, droppedCommands, warnings) => {
  if (!droppedCommands.length) {
    return text;
  }

  const result = removeCommandEntries(text, droppedCommands);
  const missing = droppedCommands.filter((commandId) => !result.removed.includes(commandId));
  if (missing.length) {
    warnings.push(`${COMMANDS_FILE} has no command ${missing.join(', ')} to drop for this data layer`);
  }
  return result.source;
};

// definition.js takes the catalog price and, for an app without backend, loses backend.namespace;
// commands.contribution.mjs keeps the commands of the app's data layer.
const officialTransform = (app, droppedCommands, warnings) => (relativePath, text) => {
  if (relativePath === COMMANDS_FILE) {
    return applyLayerCommands(text, droppedCommands, warnings);
  }

  if (relativePath !== DEFINITION_FILE) {
    return text;
  }

  const priced = applyCatalogPricing(text, app.pricing, warnings);
  const shaped = applyBackendNamespace(priced, app.backend, warnings);
  assertCommonJsSyntax(shaped, DEFINITION_FILE);
  return shaped;
};

/**
 * Runs the repository's prettier over every script and JSON file of the plan: names and descriptions longer than
 * the template's samples move line breaks, and lint requires prettier's output. Answers how many files it formatted.
 */
const formatPlannedFiles = async (repoRoot, files, warnings) => {
  const formattable = files.filter((file) => file.formattable && !Buffer.isBuffer(file.content));
  if (!formattable.length) {
    return 0;
  }

  if (!loadRepoPrettier(repoRoot)) {
    warnings.push(
      `No prettier for ${path.basename(repoRoot)} (not installed, or STONEOS_PRETTIER=off): ${formattable.length} files were left unformatted; run npx prettier --write on them before linting`,
    );
    return 0;
  }

  let formatted = 0;
  for (const file of formattable) {
    if (await isIgnoredByRepoPrettier(repoRoot, file.targetPath)) {
      continue;
    }

    try {
      file.content = await formatForRepo(repoRoot, file.targetPath, file.content);
      formatted += 1;
    } catch (error) {
      throw new LoomError(
        ERROR_CODES.templateDrift,
        `${toPosix(path.relative(repoRoot, file.targetPath))} does not parse after instantiation: ${error.message}`,
      );
    }
  }
  return formatted;
};

/**
 * `link-loom create app <slug>`: a StoneOS app of App Engine (src/official-apps/<category>/<slug>/) from the
 * stoneos-business-app scaffold and, with a backend, its namespace in the LLC backend (src/namespaces/<slug>/) from
 * the app-namespace scaffold, both registered in their index.js under the shared registry lock. The same result as
 * stoneos/tools/new-app.mjs, as a plan the CLI can show, dry-run and apply atomically.
 */
export default async function appGenerator(tree, options, context = {}) {
  const paths = resolveWorkspace({ cwd: context.cwd, env: context.env, workspace: options.workspace });
  const inTree = (target) => toPosix(path.relative(tree.root, target));
  const manifest = loadManifest(paths.manifestPath);

  const { app, warnings, fromManifest } = resolveAppSpec({ slug: options.slug, flags: newAppFlags(options), manifest });
  checkTemplates(paths, app.backend);

  const { dataLayers, placeholders, storeCategoryNames, storeCategoryOf } = loadScaffoldContract(
    paths.frontendTemplateDir,
  );
  app.storeCategory = options.storeCategory || storeCategoryOf?.(app.suite) || DEFAULT_STORE_CATEGORY;
  if (storeCategoryNames && !storeCategoryNames.includes(app.storeCategory)) {
    throw new LoomError(
      ERROR_CODES.validation,
      `--store-category must be one of ${storeCategoryNames.join(', ')} (the App Store catalog); got "${app.storeCategory}"`,
      { missing: [], problems: [{ field: 'storeCategory', message: `one of ${storeCategoryNames.join(', ')}` }] },
    );
  }
  const values = buildPlaceholderValues(app);

  const frontendDir = path.join(paths.officialAppsDir, app.category, app.slug);
  const backendDir = path.join(paths.namespacesDir, app.slug);
  const elsewhere = officialAppFolders(paths.officialAppsDir, app.slug).filter((folder) => folder !== frontendDir);
  if (elsewhere.length) {
    throw new LoomError(ERROR_CODES.targetExists, `${app.slug} already exists in another category`, {
      path: elsewhere.map(inTree).join(', '),
    });
  }

  const existing = [frontendDir, ...(app.backend ? [backendDir] : [])].filter(isDirectory);
  if (existing.length && !context.force) {
    throw new LoomError(ERROR_CODES.targetExists, `Refusing to overwrite ${existing.map(inTree).join(', ')}`, {
      path: existing.map(inTree).join(', '),
      next: ['Pass --force to replace it'],
    });
  }
  if (!app.backend && isDirectory(backendDir)) {
    warnings.push(`${inTree(backendDir)} exists but the app has no backend; it was left untouched`);
  }
  if (!app.backend) {
    warnings.push(
      'The app has no backend, so it has no constants/agent-signal.constants.js: declare its agent signals in definition.js ' +
        '(agent_signals[] { id, kind: observe | recommend, title, description, source, human_route }, platform-facade §8). ' +
        'Without an API of its own, an agent never executes anything in it.',
    );
  }

  const droppedCommands = droppedLayerCommands(dataLayers, app.backend, values);
  const officialPlan = planTemplateTree({
    sourceDir: path.join(paths.frontendTemplateDir, 'official'),
    targetDir: frontendDir,
    values,
    transform: officialTransform(app, droppedCommands, warnings),
  });
  const drift = placeholders ? placeholderDrift(placeholders) : null;
  if (drift && (drift.missing.length || drift.extra.length)) {
    warnings.push(
      `The scaffold's PLACEHOLDERS differ from the contract (missing: ${drift.missing.join(', ') || 'none'}; extra: ${drift.extra.join(', ') || 'none'})`,
    );
  }
  const filesPlan = planTemplateTree({
    sourceDir: path.join(paths.frontendTemplateDir, 'files'),
    targetDir: path.join(frontendDir, 'files'),
    values,
    dataLayers,
    withBackend: app.backend,
  });
  const backendPlan = app.backend
    ? planTemplateTree({ sourceDir: paths.backendTemplateDir, targetDir: backendDir, values })
    : null;

  if (!dataLayers) {
    warnings.push('The frontend scaffold declares no DATA_LAYERS in its index.js; every service file was copied');
  }
  if (filesPlan.missingLayerFiles.length) {
    warnings.push(`DATA_LAYERS lists files the scaffold does not have: ${filesPlan.missingLayerFiles.join(', ')}`);
  }
  const unknownTokens = [
    ...officialPlan.unknownTokens,
    ...filesPlan.unknownTokens,
    ...(backendPlan?.unknownTokens || []),
  ];
  if (unknownTokens.length) {
    warnings.push(`Unknown placeholders left as they were: ${unknownTokens.join(', ')}`);
  }
  if (filesPlan.files.some((file) => file.relativePath === 'icon.svg')) {
    warnings.push(
      `${ICON_PATH} is the template placeholder: design the app's own SVG logo (Google style, colorful, with tonal depth, like Notes, Calendar, Chat, Sheets, Docs and Drive; see progress/quality-baseline.md). commit-app.mjs refuses the placeholder.`,
    );
  }

  const frontendFiles = [...officialPlan.files, ...filesPlan.files];
  const frontendFormatted = await formatPlannedFiles(paths.appEngineRoot, frontendFiles, warnings);
  const backendFormatted = backendPlan ? await formatPlannedFiles(paths.backendRoot, backendPlan.files, warnings) : 0;

  // --force replaces the app: what the planned files do not overwrite is deleted.
  for (const dirPath of existing) {
    for (const relativePath of listFiles(dirPath)) {
      tree.delete(inTree(path.join(dirPath, relativePath)));
    }
  }
  for (const file of [...frontendFiles, ...(backendPlan?.files || [])]) {
    tree.overwrite(inTree(file.targetPath), file.content);
  }

  // The registries are shared with every other app being created: they are read and rewritten once for the plan,
  // and again under the lock right before writing, so an app registered meanwhile is never lost.
  const registryWrites = new Set();
  const writeRegistry = (filePath, result, current) => {
    if (result.changed) {
      tree.overwrite(inTree(filePath), result.content);
      registryWrites.add(filePath);
      return;
    }

    if (registryWrites.has(filePath) && current !== null) {
      tree.overwrite(inTree(filePath), current);
    }
  };
  const register = async () => {
    const officialContent = readFileIfExists(paths.officialAppsRegistry);
    if (officialContent === null) {
      throw new LoomError(ERROR_CODES.notAvailable, `${inTree(paths.officialAppsRegistry)} does not exist`);
    }

    const official = await addOfficialAppEntry({
      repoRoot: paths.appEngineRoot,
      filePath: paths.officialAppsRegistry,
      content: officialContent,
      category: app.category,
      slug: app.slug,
      header: app.suiteName,
    });
    writeRegistry(paths.officialAppsRegistry, official, officialContent);

    if (!app.backend) {
      return { official, namespaces: null };
    }

    const namespacesContent = readFileIfExists(paths.namespacesRegistry);
    const namespaces = await addNamespaceEntry({
      repoRoot: paths.backendRoot,
      filePath: paths.namespacesRegistry,
      content: namespacesContent,
      slug: app.slug,
    });
    writeRegistry(paths.namespacesRegistry, namespaces, namespacesContent);
    return { official, namespaces };
  };
  const registered = await register();

  // What to run next, from where the CLI ran: the app's gate and, with a backend, its namespace tests.
  const fromCwd = (target) => toPosix(path.relative(context.cwd || tree.root, target)) || '.';
  const checkApp = paths.workspaceRoot && path.join(paths.workspaceRoot, 'stoneos', 'tools', 'check-app.mjs');
  const next = [
    ...(checkApp && fs.existsSync(checkApp) ? [`node ${fromCwd(checkApp)} ${app.slug}`] : []),
    ...(app.backend ? [`cd ${fromCwd(paths.backendRoot)} && npm run test:app -- ${app.slug}`] : []),
  ];

  return {
    warnings,
    project: {
      kind: 'app',
      root: tree.root,
      slug: app.slug,
      name: app.name,
      nameEs: app.nameEs,
      suite: app.suite,
      suiteName: app.suiteName,
      category: app.category,
      storeCategory: app.storeCategory,
      backend: app.backend,
      pricing: app.pricing,
      fromManifest,
      frontend: {
        dir: inTree(frontendDir),
        files: frontendFiles.length,
        formatted: frontendFormatted,
        dataLayer: filesPlan.dataLayer,
        droppedLayerFiles: filesPlan.dropped,
        droppedCommands,
      },
      backendNamespace: backendPlan
        ? { dir: inTree(backendDir), files: backendPlan.files.length, formatted: backendFormatted }
        : null,
      registry: {
        officialApps: { file: inTree(paths.officialAppsRegistry), route: registered.official.route },
        namespaces: registered.namespaces
          ? { file: inTree(paths.namespacesRegistry), prefix: registered.namespaces.entry.prefix }
          : null,
      },
      placeholders: values,
    },
    next,
    commit: (apply) =>
      withRegistryLock(
        { lockModule: paths.lockModule, env: context.env, label: `link-loom create app ${app.slug}` },
        async () => {
          await register();
          return apply();
        },
      ),
  };
}

// The app lands in two repositories of the workspace: the plan is written against the folder that holds both.
appGenerator.treeRoot = (options, { cwd, env }) =>
  resolveWorkspace({ cwd, env, workspace: options.workspace }).treeRoot;
