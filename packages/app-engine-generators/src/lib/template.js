// Ported from stoneos/tools/lib/template.mjs: keep both in step until new-app.mjs runs on this collection.
/**
 * Instantiation of the step-0 templates: placeholder replacement (escaped for
 * the place each token sits in), selection of the sample entity's data layer
 * (as declared by the scaffold's DATA_LAYERS), the catalog price in
 * definition.js, and the removal of backend.namespace from definition.js for
 * apps without backend.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import {
  CODE,
  DOUBLE_QUOTE,
  SINGLE_QUOTE,
  TEMPLATE,
  findMatchingBracket,
  lexicalStates,
  splitTopLevel,
} from './js-scan.js';
import { isBinaryBuffer, listFiles } from './fs-utils.js';

export const PLACEHOLDER_TOKENS = [
  'APP_SLUG',
  'APP_SHORT',
  'APP_NAME',
  'APP_NAME_ES',
  'APP_DESCRIPTION',
  'APP_DESCRIPTION_ES',
  'SUITE_SLUG',
  'SUITE_NAME',
  'CLASS_PREFIX',
  'DATABASE_NAME',
  'API_PREFIX',
  'CATEGORY',
  'STORE_CATEGORY',
];

export const BACKEND_LAYER = 'backend';

const TOKEN_PATTERN = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx']);
const MARKUP_EXTENSIONS = new Set(['.svg', '.html', '.htm', '.xml']);
const BACKEND_ONLY_KEYS = new Set(['namespace', 'prefix', 'api_prefix', 'apiPrefix']);

export const toPascalCase = (value) =>
  String(value)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

/** Values of the placeholder contract for one app. */
export function buildPlaceholderValues(app) {
  const short = app.slug.replace(/^stoneos-/, '');

  return {
    APP_SLUG: app.slug,
    APP_SHORT: short,
    APP_NAME: app.name,
    APP_NAME_ES: app.nameEs,
    APP_DESCRIPTION: app.description,
    APP_DESCRIPTION_ES: app.descriptionEs,
    SUITE_SLUG: app.suite,
    SUITE_NAME: app.suiteName,
    CLASS_PREFIX: `${toPascalCase(app.suite)}${toPascalCase(short)}`,
    DATABASE_NAME: app.slug,
    API_PREFIX: `/apps/${app.slug}/v1`,
    CATEGORY: app.category,
    STORE_CATEGORY: app.storeCategory,
  };
}

function fileKind(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (SCRIPT_EXTENSIONS.has(extension)) {
    return 'script';
  }
  if (extension === '.json') {
    return 'json';
  }
  if (MARKUP_EXTENSIONS.has(extension)) {
    return 'markup';
  }
  return 'text';
}

/**
 * Values land in string literals of the templates. As the scaffold's own
 * index.js does, an apostrophe inside a single-quoted string becomes the
 * typographic one (the string stays single-quoted, so the file keeps its
 * formatting) and line breaks collapse to a space; other quotes are escaped.
 */
function escapeForScript(value, state) {
  const text = String(value);

  if (state === SINGLE_QUOTE) {
    return text
      .replace(/\\/g, '\\\\')
      .replace(/'/g, '\u2019')
      .replace(/\s*\r?\n\s*/g, ' ');
  }
  if (state === DOUBLE_QUOTE) {
    return text
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\s*\r?\n\s*/g, ' ');
  }
  if (state === TEMPLATE) {
    return text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
  }
  return text;
}

const escapeForMarkup = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Replaces every known {{TOKEN}} of `text`; unknown tokens are left as they are and reported. */
export function replacePlaceholders(text, values, filePath) {
  const kind = fileKind(filePath);
  const states = kind === 'script' ? lexicalStates(text) : null;
  const unknownTokens = new Set();

  const output = text.replace(TOKEN_PATTERN, (match, token, offset) => {
    if (!Object.prototype.hasOwnProperty.call(values, token)) {
      unknownTokens.add(token);
      return match;
    }

    const value = String(values[token]);
    if (kind === 'json') {
      return JSON.stringify(value).slice(1, -1);
    }
    if (kind === 'markup') {
      return escapeForMarkup(value);
    }
    if (kind === 'script') {
      return escapeForScript(value, states[offset]);
    }
    return value;
  });

  return { text: output, unknownTokens: [...unknownTokens] };
}

export function replacePathPlaceholders(relativePath, values) {
  return relativePath.replace(TOKEN_PATTERN, (match, token) =>
    Object.prototype.hasOwnProperty.call(values, token) ? String(values[token]) : match,
  );
}

/**
 * What the frontend scaffold declares in its index.js:
 *   DATA_LAYERS  { backend: { module: './records.backend.service', files: ['/src/...'] },
 *                  data:    { module: './records.data.service',    files: ['/src/...'] } }
 *   PLACEHOLDERS the token list it fills (must match PLACEHOLDER_TOKENS)
 *   STORE_CATEGORY_NAMES, storeCategoryOf(suite)  the closed App Store catalog and the category of a suite
 * Each is null when the scaffold has no index.js or does not export it.
 */
export function loadScaffoldContract(templateDir) {
  const indexPath = path.join(templateDir, 'index.js');
  if (!fs.existsSync(indexPath)) {
    return { dataLayers: null, placeholders: null, storeCategoryNames: null, storeCategoryOf: null };
  }

  const scaffold = createRequire(indexPath)(indexPath);
  const dataLayers = scaffold?.DATA_LAYERS && typeof scaffold.DATA_LAYERS === 'object' ? scaffold.DATA_LAYERS : null;
  const placeholders = Array.isArray(scaffold?.PLACEHOLDERS) ? scaffold.PLACEHOLDERS : null;
  const storeCategoryNames = Array.isArray(scaffold?.STORE_CATEGORY_NAMES) ? scaffold.STORE_CATEGORY_NAMES : null;
  const storeCategoryOf = typeof scaffold?.storeCategoryOf === 'function' ? scaffold.storeCategoryOf : null;
  return { dataLayers, placeholders, storeCategoryNames, storeCategoryOf };
}

/** Tokens of the contract missing from `declared`, and tokens `declared` adds. */
export function placeholderDrift(declared) {
  return {
    missing: PLACEHOLDER_TOKENS.filter((token) => !declared.includes(token)),
    extra: declared.filter((token) => !PLACEHOLDER_TOKENS.includes(token)),
  };
}

const stripLeadingSlash = (filePath) => String(filePath).replace(/^\/+/, '');

/**
 * Keeps the files of the app's data layer: `backend` for an app with a
 * namespace, the other declared layer (the App Data Store) otherwise. Files of
 * the other layers are dropped, and in the kept files the import specifier of
 * the backend layer's module is pointed at the selected layer's module (the
 * sample entity's service entry re-exports it).
 */
export function selectDataLayer(relativePaths, dataLayers, withBackend) {
  const layerNames = Object.keys(dataLayers);
  if (!dataLayers[BACKEND_LAYER]) {
    throw new Error(`The scaffold's DATA_LAYERS has no "${BACKEND_LAYER}" layer (found: ${layerNames.join(', ')})`);
  }

  const otherLayers = layerNames.filter((name) => name !== BACKEND_LAYER);
  if (!withBackend && otherLayers.length !== 1) {
    throw new Error(
      `The scaffold's DATA_LAYERS must declare exactly one layer besides "${BACKEND_LAYER}" (found: ${layerNames.join(', ')})`,
    );
  }

  const selected = withBackend ? BACKEND_LAYER : otherLayers[0];
  const droppedPaths = new Set(
    layerNames
      .filter((name) => name !== selected)
      .flatMap((name) => (dataLayers[name].files || []).map(stripLeadingSlash)),
  );
  const declaredPaths = layerNames.flatMap((name) => (dataLayers[name].files || []).map(stripLeadingSlash));
  const existing = new Set(relativePaths);

  return {
    selected,
    kept: relativePaths.filter((relativePath) => !droppedPaths.has(relativePath)),
    dropped: relativePaths.filter((relativePath) => droppedPaths.has(relativePath)),
    missing: declaredPaths.filter((declaredPath) => !existing.has(declaredPath)),
    moduleRewrite:
      selected === BACKEND_LAYER ? null : { from: dataLayers[BACKEND_LAYER].module, to: dataLayers[selected].module },
  };
}

function rewriteModuleSpecifier(text, moduleRewrite) {
  if (!moduleRewrite?.from || !moduleRewrite?.to) {
    return text;
  }

  return ["'", '"'].reduce(
    (current, quote) =>
      current.split(`${quote}${moduleRewrite.from}${quote}`).join(`${quote}${moduleRewrite.to}${quote}`),
    text,
  );
}

function lineStartOf(source, index) {
  return source.lastIndexOf('\n', index - 1) + 1;
}

function propertyKey(text) {
  const withoutComments = text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .trim();
  const match = withoutComments.match(/^['"]?([A-Za-z_$][\w$]*)['"]?\s*:/);
  return match ? match[1] : null;
}

function findCodeMatch(source, states, pattern, from, to) {
  const regex = new RegExp(pattern.source, 'g');
  regex.lastIndex = from;
  let match = regex.exec(source);

  while (match && match.index < to) {
    if (states[match.index] === CODE) {
      return match;
    }
    match = regex.exec(source);
  }

  return null;
}

/** Removes backend.namespace (and the whole backend property when nothing else is left in it) from a definition.js source. */
export function removeBackendNamespace(source) {
  const states = lexicalStates(source);
  const exportMatch = findCodeMatch(source, states, /module\.exports\s*=\s*\{/, 0, source.length);
  if (!exportMatch) {
    throw new Error('definition.js does not export an object literal');
  }

  const exportOpen = exportMatch.index + exportMatch[0].length - 1;
  const exportClose = findMatchingBracket(source, states, exportOpen);
  const backendProperty = splitTopLevel(source, states, exportOpen + 1, exportClose).find(
    (property) => propertyKey(property.text) === 'backend',
  );
  if (!backendProperty) {
    return { source, changed: false };
  }

  const keyMatch = findCodeMatch(source, states, /backend\s*:\s*\{/, backendProperty.start, backendProperty.end);
  if (!keyMatch) {
    throw new Error('definition.js: backend is not an object literal; remove backend.namespace by hand');
  }

  const keyIndex = keyMatch.index;
  const openBrace = keyIndex + keyMatch[0].length - 1;
  const closeBrace = findMatchingBracket(source, states, openBrace);
  const properties = splitTopLevel(source, states, openBrace + 1, closeBrace);
  const remaining = properties.filter((property) => !BACKEND_ONLY_KEYS.has(propertyKey(property.text)));

  if (remaining.length === properties.length) {
    return { source, changed: false };
  }

  const keyLineStart = lineStartOf(source, keyIndex);
  if (source.slice(keyLineStart, keyIndex).trim() !== '') {
    throw new Error('definition.js: backend is not on its own line; remove backend.namespace by hand');
  }

  if (remaining.length > 0) {
    const indent = source.slice(keyLineStart, keyIndex);
    const body = remaining.map((property) => `${indent}  ${property.text.trim()},`).join('\n');
    const rebuilt = `${source.slice(0, openBrace + 1)}\n${body}\n${indent}${source.slice(closeBrace)}`;
    return { source: rebuilt, changed: true, removedWholeProperty: false };
  }

  let end = closeBrace + 1;
  while (source[end] === ' ' || source[end] === '\t') {
    end += 1;
  }
  if (source[end] === ',') {
    end += 1;
  }
  while (source[end] === ' ' || source[end] === '\t') {
    end += 1;
  }
  if (source[end] === '\n') {
    end += 1;
  }

  const leadingSpace = backendProperty.text.length - backendProperty.text.trimStart().length;
  const propertyLineStart = lineStartOf(source, backendProperty.start + leadingSpace);
  return {
    source: `${source.slice(0, propertyLineStart)}${source.slice(end)}`,
    changed: true,
    removedWholeProperty: true,
  };
}

/**
 * Ids of the Command Center commands (placeholders filled) that belong to the data layers the app
 * does not keep: a layer declares in DATA_LAYERS the commands only its data can answer.
 */
export function droppedLayerCommands(dataLayers, withBackend, values) {
  if (!dataLayers) {
    return [];
  }

  const selected = withBackend ? BACKEND_LAYER : Object.keys(dataLayers).find((name) => name !== BACKEND_LAYER);
  return Object.entries(dataLayers)
    .filter(([name]) => name !== selected)
    .flatMap(([, layer]) => (Array.isArray(layer.commands) ? layer.commands : []))
    .map((commandId) => replacePathPlaceholders(commandId, values));
}

function stringLiteralValue(text) {
  const trimmed = text.trim();
  const quote = trimmed[0];
  if ((quote !== "'" && quote !== '"') || trimmed[trimmed.length - 1] !== quote) {
    return null;
  }
  return trimmed.slice(1, -1);
}

function commandIdOf(source, states, entry) {
  const openBrace = entry.start + (entry.text.length - entry.text.trimStart().length);
  if (source[openBrace] !== '{') {
    return null;
  }

  const closeBrace = findMatchingBracket(source, states, openBrace);
  const idProperty = splitTopLevel(source, states, openBrace + 1, closeBrace).find(
    (property) => propertyKey(property.text) === 'id',
  );
  if (!idProperty) {
    return null;
  }

  return stringLiteralValue(idProperty.text.slice(idProperty.text.indexOf(':') + 1));
}

/**
 * Removes from a commands.contribution.mjs source the command entries whose `id` is in `commandIds`
 * (the whole entry with its comma). Answers { source, removed } with the ids it removed.
 */
export function removeCommandEntries(source, commandIds) {
  const wanted = new Set(commandIds);
  if (!wanted.size) {
    return { source, removed: [] };
  }

  const states = lexicalStates(source);
  const exportMatch = findCodeMatch(source, states, /export\s+default\s*\[/, 0, source.length);
  if (!exportMatch) {
    throw new Error('commands.contribution.mjs does not export an array literal');
  }

  const openBracket = exportMatch.index + exportMatch[0].length - 1;
  const closeBracket = findMatchingBracket(source, states, openBracket);
  const entries = splitTopLevel(source, states, openBracket + 1, closeBracket).filter((entry) =>
    wanted.has(commandIdOf(source, states, entry)),
  );

  let output = source;
  for (const entry of [...entries].reverse()) {
    const withComma = output[entry.end] === ',';
    output = `${output.slice(0, entry.start)}${output.slice(withComma ? entry.end + 1 : entry.end)}`;
  }

  return { source: output, removed: entries.map((entry) => commandIdOf(source, states, entry)) };
}

/**
 * Replaces the top-level `pricing` property of a definition.js source with `pricing` (an object of
 * string values), one key per line. Answers { source, changed }; changed is false when the source
 * has no pricing property.
 */
export function setDefinitionPricing(source, pricing) {
  const states = lexicalStates(source);
  const exportMatch = findCodeMatch(source, states, /module\.exports\s*=\s*\{/, 0, source.length);
  if (!exportMatch) {
    throw new Error('definition.js does not export an object literal');
  }

  const exportOpen = exportMatch.index + exportMatch[0].length - 1;
  const exportClose = findMatchingBracket(source, states, exportOpen);
  const property = splitTopLevel(source, states, exportOpen + 1, exportClose).find(
    (candidate) => propertyKey(candidate.text) === 'pricing',
  );
  if (!property) {
    return { source, changed: false };
  }

  const keyMatch = findCodeMatch(source, states, /pricing\s*:/, property.start, property.end);
  const keyLineStart = lineStartOf(source, keyMatch.index);
  const indent = source.slice(keyLineStart, keyMatch.index);
  if (indent.trim() !== '') {
    throw new Error('definition.js: pricing is not on its own line; set the catalog price by hand');
  }

  const valueEnd = property.end - (property.text.length - property.text.trimEnd().length);
  const body = Object.entries(pricing)
    .map(([key, value]) => `${indent}  ${key}: '${escapeForScript(value, SINGLE_QUOTE)}',`)
    .join('\n');
  return {
    source: `${source.slice(0, keyMatch.index)}pricing: {\n${body}\n${indent}}${source.slice(valueEnd)}`,
    changed: true,
  };
}

/** Throws when a CommonJS source does not parse. */
export function assertCommonJsSyntax(source, label) {
  try {
    new vm.Script(`(function (module, exports, require) {\n${source}\n})`, { filename: label });
  } catch (error) {
    throw new Error(`${label} is not valid JavaScript after instantiation: ${error.message}`, { cause: error });
  }
}

/**
 * Builds the list of files to write for one template tree, without writing.
 * `dataLayers` + `withBackend` select the sample entity's data layer;
 * `transform(relativeTargetPath, text)` can rewrite a text file after the replacement and returns
 * the text. Every script and JSON file is marked `formattable`: a value longer than the template's
 * sample moves line breaks, so the caller runs the repository's prettier over all of them.
 */
export function planTemplateTree({
  sourceDir,
  targetDir,
  values,
  dataLayers = null,
  withBackend = true,
  transform = null,
}) {
  const sourcePaths = listFiles(sourceDir);
  const layer = dataLayers ? selectDataLayer(sourcePaths, dataLayers, withBackend) : null;
  const keptPaths = layer ? layer.kept : sourcePaths;

  const files = [];
  const unknownTokens = new Set();

  for (const sourceRelativePath of keptPaths) {
    const buffer = fs.readFileSync(path.join(sourceDir, sourceRelativePath));
    const targetRelativePath = replacePathPlaceholders(sourceRelativePath, values);

    if (isBinaryBuffer(buffer)) {
      files.push({
        relativePath: targetRelativePath,
        targetPath: path.join(targetDir, targetRelativePath),
        content: buffer,
        formattable: false,
      });
      continue;
    }

    const kind = fileKind(targetRelativePath);
    const replaced = replacePlaceholders(buffer.toString('utf8'), values, targetRelativePath);
    replaced.unknownTokens.forEach((token) => unknownTokens.add(`${token} (${targetRelativePath})`));
    const rewired = kind === 'script' ? rewriteModuleSpecifier(replaced.text, layer?.moduleRewrite) : replaced.text;

    files.push({
      relativePath: targetRelativePath,
      targetPath: path.join(targetDir, targetRelativePath),
      content: transform ? transform(targetRelativePath, rewired) : rewired,
      formattable: kind === 'script' || kind === 'json',
    });
  }

  files.sort((left, right) => (left.relativePath < right.relativePath ? -1 : 1));
  return {
    files,
    dataLayer: layer ? layer.selected : null,
    dropped: layer ? layer.dropped : [],
    missingLayerFiles: layer ? layer.missing : [],
    unknownTokens: [...unknownTokens],
  };
}
