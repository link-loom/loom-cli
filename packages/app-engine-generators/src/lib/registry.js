// Ported from stoneos/tools/lib/registry.mjs: keep both in step until new-app.mjs runs on this collection.
/**
 * Editing of the two shared registries:
 *   - App Engine: src/official-apps/index.js  -> { route: '<category>/<slug>' }
 *   - LLC backend: src/namespaces/index.js    -> { name, root, prefix }
 *
 * Everything the tools add lives in a managed block at the end of the array,
 * opened by a marker comment. The block is always rendered in canonical order
 * (official apps grouped by category with one comment per suite and sorted by
 * route; namespaces sorted by name), so the final text depends only on which
 * apps are registered, never on the order in which they were added. That is
 * what lets commit-app.mjs rebuild "HEAD + this app's entry" and end up, once
 * every app is committed, with exactly the working-tree file.
 * Entries above the marker (hand-written ones) are never touched.
 */
import { CODE, findMatchingBracket, lexicalStates } from './js-scan.js';

export const OFFICIAL_APPS_MARKER = '// StoneOS business apps (managed by stoneos/tools/new-app.mjs)';
export const NAMESPACES_MARKER = '// StoneOS app namespaces (managed by stoneos/tools/new-app.mjs)';

const NEW_NAMESPACES_REGISTRY = `/**
 * Namespaces of the LLC backend (Link Loom SDK namespaces). Every StoneOS app
 * with a backend is a namespace in src/namespaces/<slug>/, mounted at
 * /apps/<slug>/v1. The entries under the marker are added and removed by
 * stoneos/tools/new-app.mjs.
 */
module.exports = [];
`;

const PROPERTY_PATTERN = /([A-Za-z_$][\w$]*)\s*:\s*(['"])((?:\\.|(?!\2).)*)\2/g;

export function newNamespacesRegistry() {
  return NEW_NAMESPACES_REGISTRY;
}

export function slugFromRoute(route) {
  return String(route).split('/').pop();
}

function unescapeLiteral(value) {
  return value.replace(/\\(.)/g, '$1');
}

function readProperties(text) {
  const properties = {};
  for (const match of text.matchAll(PROPERTY_PATTERN)) {
    properties[match[1]] = unescapeLiteral(match[3]);
  }
  return properties;
}

function locateArray(content) {
  const states = lexicalStates(content);

  for (let index = 0; index < content.length; index += 1) {
    if (content[index] !== '[' || states[index] !== CODE) {
      continue;
    }

    let previous = index - 1;
    while (previous >= 0 && (states[previous] !== CODE || /\s/.test(content[previous]))) {
      previous -= 1;
    }

    if (previous >= 0 && content[previous] === '=' && content[previous - 1] !== '=') {
      return { open: index, close: findMatchingBracket(content, states, index) };
    }
  }

  throw new Error('No array literal assigned in the registry file');
}

function isBalanced(text) {
  const states = lexicalStates(text);
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (states[index] !== CODE) {
      continue;
    }
    if (text[index] === '{') {
      depth += 1;
    }
    if (text[index] === '}') {
      depth -= 1;
    }
  }
  return depth === 0;
}

function parseManagedBlock(lines) {
  const items = [];
  let currentHeader = null;
  let buffer = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (buffer !== null) {
      buffer += `\n${line}`;
      if (isBalanced(buffer)) {
        items.push({ properties: readProperties(buffer), header: currentHeader });
        buffer = null;
      }
      continue;
    }

    if (!trimmed) {
      continue;
    }

    if (trimmed.startsWith('//')) {
      currentHeader = trimmed.replace(/^\/\/\s?/, '');
      continue;
    }

    if (trimmed.startsWith('{')) {
      buffer = line;
      if (isBalanced(buffer)) {
        items.push({ properties: readProperties(buffer), header: currentHeader });
        buffer = null;
      }
      continue;
    }

    throw new Error(`Unexpected line in the managed block of the registry: ${trimmed}`);
  }

  if (buffer !== null) {
    throw new Error('Unterminated entry in the managed block of the registry');
  }

  return items;
}

function parseRegistry(content, marker) {
  const { open, close } = locateArray(content);
  const lines = content.slice(open + 1, close).split('\n');

  if (lines.length && lines[0].trim() === '') {
    lines.shift();
  }
  if (lines.length && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }

  const markerIndex = lines.findIndex((line) => line.trim() === marker);
  const unmanagedLines = markerIndex === -1 ? lines : lines.slice(0, markerIndex);
  while (unmanagedLines.length && unmanagedLines[unmanagedLines.length - 1].trim() === '') {
    unmanagedLines.pop();
  }

  return {
    head: content.slice(0, open + 1),
    tail: content.slice(close),
    unmanagedLines,
    unmanagedText: unmanagedLines.join('\n'),
    items: markerIndex === -1 ? [] : parseManagedBlock(lines.slice(markerIndex + 1)),
  };
}

function withTrailingComma(lines) {
  const result = [...lines];

  for (let index = result.length - 1; index >= 0; index -= 1) {
    const line = result[index];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
      continue;
    }

    const states = lexicalStates(line);
    let lastCode = line.length - 1;
    while (lastCode >= 0 && (states[lastCode] !== CODE || /\s/.test(line[lastCode]))) {
      lastCode -= 1;
    }
    if (lastCode >= 0 && line[lastCode] !== ',' && line[lastCode] !== '[') {
      result[index] = `${line.slice(0, lastCode + 1)},${line.slice(lastCode + 1)}`;
    }
    return result;
  }

  return result;
}

function indentUnit(style) {
  return style.useTabs ? '\t' : ' '.repeat(style.tabWidth || 2);
}

function quoteLiteral(value, style) {
  const quote = style.singleQuote ? "'" : '"';
  const escaped = String(value).replace(/\\/g, '\\\\').split(quote).join(`\\${quote}`);
  return `${quote}${escaped}${quote}`;
}

/** Renders one array element the way prettier prints it: on one line when it fits, expanded otherwise. */
export function renderObjectEntry(properties, style) {
  const indent = indentUnit(style);
  const pairs = properties.map(([key, value]) => `${key}: ${quoteLiteral(value, style)}`);
  const inner = style.bracketSpacing === false ? `{${pairs.join(', ')}}` : `{ ${pairs.join(', ')} }`;
  const flat = `${indent}${inner},`;
  const width = flat.replace(/\t/g, ' '.repeat(style.tabWidth || 2)).length;

  if (width <= (style.printWidth || 80)) {
    return [flat];
  }

  const trailingComma = style.trailingComma === 'none' ? '' : ',';
  return [
    `${indent}{`,
    ...pairs.map((pair, index) => `${indent}${indent}${pair}${index === pairs.length - 1 ? trailingComma : ','}`),
    `${indent}},`,
  ];
}

function renderRegistry(parsed, managedLines) {
  const unmanagedLines = managedLines.length ? withTrailingComma(parsed.unmanagedLines) : parsed.unmanagedLines;
  const allLines = [...unmanagedLines, ...managedLines];
  const inner = allLines.length ? `\n${allLines.join('\n')}\n` : '';
  return `${parsed.head}${inner}${parsed.tail}`;
}

/* ---------------------------------------------------------------- official apps */

function officialItems(parsed) {
  return parsed.items.map((item) => {
    const route = item.properties.route;
    if (!route) {
      throw new Error('An entry of the managed block of official-apps/index.js has no route');
    }
    return { route, category: route.split('/')[0], slug: slugFromRoute(route), header: item.header };
  });
}

function renderOfficialBlock(items, style) {
  if (items.length === 0) {
    return [];
  }

  const indent = indentUnit(style);
  const sorted = [...items].sort((left, right) => (left.route < right.route ? -1 : left.route > right.route ? 1 : 0));
  const lines = [`${indent}${OFFICIAL_APPS_MARKER}`];
  let currentCategory = null;

  for (const item of sorted) {
    if (item.category !== currentCategory) {
      currentCategory = item.category;
      const header =
        sorted.find((candidate) => candidate.category === item.category && candidate.header)?.header || item.category;
      lines.push(`${indent}// ${header}`);
    }
    lines.push(...renderObjectEntry([['route', item.route]], style));
  }

  return lines;
}

function unmanagedRoutes(parsed) {
  return [...parsed.unmanagedText.matchAll(/route\s*:\s*(['"])((?:\\.|(?!\1).)*)\1/g)].map((match) => match[2]);
}

export function findOfficialApp(content, slug) {
  const parsed = parseRegistry(content, OFFICIAL_APPS_MARKER);
  const managed = officialItems(parsed).find((item) => item.slug === slug);
  if (managed) {
    const header =
      officialItems(parsed).find((item) => item.category === managed.category && item.header)?.header || null;
    return { ...managed, header, managed: true };
  }

  const route = unmanagedRoutes(parsed).find((candidate) => slugFromRoute(candidate) === slug);
  return route ? { route, category: route.split('/')[0], slug, header: null, managed: false } : null;
}

export function upsertOfficialApp(content, { category, slug, header }, style) {
  const parsed = parseRegistry(content, OFFICIAL_APPS_MARKER);
  const route = `${category}/${slug}`;
  const items = officialItems(parsed);
  const existing = items.find((item) => item.slug === slug);

  if (existing && existing.route !== route) {
    throw new Error(`${slug} is already registered as "${existing.route}" in official-apps/index.js`);
  }
  if (existing) {
    return { content, changed: false, managed: true, route };
  }

  const handWritten = unmanagedRoutes(parsed).find((candidate) => slugFromRoute(candidate) === slug);
  if (handWritten && handWritten !== route) {
    throw new Error(`${slug} is already registered as "${handWritten}" in official-apps/index.js`);
  }
  if (handWritten) {
    return { content, changed: false, managed: false, route };
  }

  const groupHeader = items.find((item) => item.category === category && item.header)?.header;
  const nextItems = [...items, { route, category, slug, header: groupHeader || header || category }];
  return {
    content: renderRegistry(parsed, renderOfficialBlock(nextItems, style)),
    changed: true,
    managed: true,
    route,
  };
}

export function removeOfficialApp(content, { slug }, style) {
  const parsed = parseRegistry(content, OFFICIAL_APPS_MARKER);
  const items = officialItems(parsed);
  const existing = items.find((item) => item.slug === slug);

  if (!existing) {
    const handWritten = unmanagedRoutes(parsed).some((candidate) => slugFromRoute(candidate) === slug);
    return { content, changed: false, handWritten };
  }

  const nextItems = items.filter((item) => item !== existing);
  return {
    content: renderRegistry(parsed, renderOfficialBlock(nextItems, style)),
    changed: true,
    route: existing.route,
  };
}

/* ------------------------------------------------------------------- namespaces */

export function namespaceEntryFor(slug) {
  return { name: slug, root: `namespaces/${slug}`, prefix: `/apps/${slug}/v1` };
}

function namespaceItems(parsed) {
  return parsed.items.map((item) => {
    const { name, root, prefix } = item.properties;
    if (!name || !root) {
      throw new Error('An entry of the managed block of namespaces/index.js has no name or root');
    }
    return { name, root, prefix };
  });
}

function renderNamespaceBlock(items, style) {
  if (items.length === 0) {
    return [];
  }

  const indent = indentUnit(style);
  const sorted = [...items].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  const lines = [`${indent}${NAMESPACES_MARKER}`];

  for (const item of sorted) {
    const properties = [
      ['name', item.name],
      ['root', item.root],
    ];
    if (item.prefix !== undefined) {
      properties.push(['prefix', item.prefix]);
    }
    lines.push(...renderObjectEntry(properties, style));
  }

  return lines;
}

function unmanagedNamespaceNames(parsed) {
  return [...parsed.unmanagedText.matchAll(/name\s*:\s*(['"])((?:\\.|(?!\1).)*)\1/g)].map((match) => match[2]);
}

export function findNamespace(content, slug) {
  if (content === null) {
    return null;
  }

  const parsed = parseRegistry(content, NAMESPACES_MARKER);
  const managed = namespaceItems(parsed).find((item) => item.name === slug);
  if (managed) {
    return { ...managed, managed: true };
  }

  return unmanagedNamespaceNames(parsed).includes(slug) ? { name: slug, managed: false } : null;
}

export function upsertNamespace(content, { slug }, style) {
  const base = content === null ? newNamespacesRegistry() : content;
  const parsed = parseRegistry(base, NAMESPACES_MARKER);
  const entry = namespaceEntryFor(slug);
  const items = namespaceItems(parsed);
  const existing = items.find((item) => item.name === slug);

  if (existing && (existing.root !== entry.root || existing.prefix !== entry.prefix)) {
    throw new Error(
      `Namespace ${slug} is already registered with root "${existing.root}" and prefix "${existing.prefix}"`,
    );
  }
  if (existing) {
    return { content: base, changed: content === null, managed: true, entry };
  }
  if (unmanagedNamespaceNames(parsed).includes(slug)) {
    return { content: base, changed: content === null, managed: false, entry };
  }

  return {
    content: renderRegistry(parsed, renderNamespaceBlock([...items, entry], style)),
    changed: true,
    managed: true,
    entry,
  };
}

export function removeNamespace(content, { slug }, style) {
  if (content === null) {
    return { content, changed: false, handWritten: false };
  }

  const parsed = parseRegistry(content, NAMESPACES_MARKER);
  const items = namespaceItems(parsed);
  const existing = items.find((item) => item.name === slug);

  if (!existing) {
    return { content, changed: false, handWritten: unmanagedNamespaceNames(parsed).includes(slug) };
  }

  const nextItems = items.filter((item) => item !== existing);
  return { content: renderRegistry(parsed, renderNamespaceBlock(nextItems, style)), changed: true };
}
