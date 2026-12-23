// What the carried pages took from the legacy stylesheet without saying so: the space the old frame left around
// them, and the custom properties (`var(--name)`) their code reads. The shell defines neither, so without them the
// pages sit flush against the edges and those properties draw nothing (a transparent button).

const COMMENTS = /\/\*[\s\S]*?\*\//g;
const DECLARATION = /(--[\w-]+|[a-z-]+)\s*:\s*([^;]+)/gi;
const VARIABLE_USE = /var\(\s*(--[\w-]+)/g;

/**
 * The top-level rules of a stylesheet. The blocks of at-rules (`@media`, `@supports`, `@font-face`) are skipped: what
 * the pages had on a narrow screen, in print or in a layout variant is not what the frame gave them.
 */
const rulesOf = (css) => {
  const text = String(css).replace(COMMENTS, '');
  const rules = [];
  let depth = 0;
  let prelude = '';
  let body = '';
  let skipping = false;
  for (const character of text) {
    if (character === '{') {
      if (depth === 0) skipping = prelude.trim().startsWith('@');
      depth += 1;
      if (depth > 1 || skipping) continue;
      body = '';
      continue;
    }
    if (character === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        if (!skipping) rules.push({ prelude, body });
        prelude = '';
        skipping = false;
      }
      continue;
    }
    if (depth === 0) prelude += character;
    else if (depth === 1 && !skipping) body += character;
  }
  return rules.map((rule) => ({
    selectors: rule.prelude
      .split(',')
      .map((selector) => selector.trim())
      .filter(Boolean),
    declarations: [...rule.body.matchAll(DECLARATION)].map(([, name, value]) => [name.trim(), value.trim()]),
  }));
};

const sidesOf = (shorthand) => {
  const values = shorthand.split(/\s+/).filter(Boolean);
  const [top, right = top, bottom = top, left = right] = values;
  return { top, right, bottom, left };
};

/**
 * The padding the legacy frame gave its pages (the `.content-page` rule of the Adminto family of themes), as
 * `{ right, bottom, left }`, or null. The top is left out: the shell already keeps the page under its top bar.
 */
export const framePaddingOf = (css) => {
  const sides = {};
  for (const rule of rulesOf(css)) {
    if (!rule.selectors.includes('.content-page')) continue;
    for (const [name, value] of rule.declarations) {
      if (name === 'padding') Object.assign(sides, sidesOf(value.replace(/\s*!important$/, '')));
      const side = /^padding-(right|bottom|left)$/.exec(name)?.[1];
      if (side) sides[side] = value.replace(/\s*!important$/, '');
    }
  }
  const padding = { right: sides.right, bottom: sides.bottom, left: sides.left };
  return Object.values(padding).some((value) => value && !/^0(px)?$/.test(value)) ? padding : null;
};

/** The custom properties a stylesheet defines, name to value; the first definition wins, as `:root` comes first. */
export const definedVariablesOf = (css) => {
  const defined = new Map();
  for (const rule of rulesOf(css)) {
    for (const [name, value] of rule.declarations) {
      if (name.startsWith('--') && !defined.has(name)) defined.set(name, value.replace(/\s*!important$/, ''));
    }
  }
  return defined;
};

/** The custom properties a piece of code or CSS reads with `var(--name)`. */
export const usedVariablesOf = (text) => new Set([...String(text).matchAll(VARIABLE_USE)].map(([, name]) => name));

/**
 * The legacy custom properties carried code reads that the new project does not define, with every legacy property
 * their values read in turn, so a value never points at a name that is missing.
 */
export const missingVariablesOf = ({ used, legacy, defined }) => {
  const missing = new Map();
  const queue = [...used];
  while (queue.length) {
    const name = queue.shift();
    if (missing.has(name) || defined.has(name) || !legacy.has(name)) continue;
    const value = legacy.get(name);
    missing.set(name, value);
    queue.push(...usedVariablesOf(value));
  }
  return new Map([...missing].sort(([left], [right]) => left.localeCompare(right)));
};

/** The stylesheet that gives the carried pages back what the legacy one gave them. */
export const legacyFrameStylesheet = ({ padding, variables }) => {
  const parts = ['/* What the legacy stylesheet gave the carried pages. Written by link-loom migrate. */'];
  if (padding) {
    const lines = ['right', 'bottom', 'left']
      .filter((side) => padding[side])
      .map((side) => `  padding-${side}: ${padding[side]};`);
    parts.push(
      `/* The space the legacy frame left around every page. */\n.content-page .content {\n${lines.join('\n')}\n}`,
    );
  }
  if (variables.size) {
    const lines = [...variables].map(([name, value]) => `  ${name}: ${value};`);
    parts.push(
      `/* Properties of the legacy theme the carried code still reads. Map them to the palette, then remove them. */\n:root {\n${lines.join('\n')}\n}`,
    );
  }
  return `${parts.join('\n\n')}\n`;
};
