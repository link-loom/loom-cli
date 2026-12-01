import MagicString from 'magic-string';

import { addEntries, addImport, parseSource, walkAst } from '@link-loom/devkit';

// The literals `link-loom check` calls colours: a lone #hex, or rgb()/rgba() with its arguments.
const COLOR = /(^|[^\w/&#-])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|rgba?\([^)]*\))/g;

export const LEGACY_COLORS = 'LEGACY_COLORS';

const PREFIX = '--ll-legacy-';

/** The CSS custom property a legacy colour lives in: hex6b6577 → --ll-legacy-hex6b6577. */
export const legacyVariableOf = (token) => `${PREFIX}${token}`;

/** The token name of a colour literal: hex6b6577, rgba0002 (digits of its arguments). */
export const tokenOf = (color) =>
  color.startsWith('#')
    ? `hex${color.slice(1).toLowerCase()}`
    : `${color.startsWith('rgba') ? 'rgba' : 'rgb'}${color.replace(/[^0-9.]/g, '').replace(/\./g, '_')}`;

const quoteOf = (value) => JSON.stringify(value);

/**
 * Every colour literal of a module read from the theme instead: a string that is only a colour becomes
 * `LEGACY_COLORS.<token>`, and a string or template that mixes one in (`1px solid #ddd`) becomes a template that
 * interpolates it. Answers the rewritten source and the colours it took, to add to theme.js.
 */
// Code that reads the digits of a hex colour (luminance, contrast, mixing) needs the literal, not a CSS variable.
const COLOR_MATH = /parseInt\([\s\S]{0,60}?,\s*16\s*\)/;

export const colorsToTokens = (source, file, { importTokens = true } = {}) => {
  // A module that computes with its colours keeps them as they are (its callers still get hex values).
  if (COLOR_MATH.test(source)) return { source, colors: {} };
  const ast = parseSource(source, file);
  if (!ast) return { source, colors: {} };
  const edited = new MagicString(source);
  const colors = {};
  const token = (color) => {
    const name = tokenOf(color);
    colors[name] = color;
    return `${LEGACY_COLORS}.${name}`;
  };

  walkAst(ast, (node, parent) => {
    if (node.type === 'StringLiteral' && parent?.type !== 'ImportDeclaration' && parent?.type !== 'JSXAttribute') {
      const matches = [...node.value.matchAll(COLOR)];
      if (!matches.length) return;
      if (matches.length === 1 && matches[0][2] === node.value.trim()) {
        edited.overwrite(node.start, node.end, token(matches[0][2]));
        return;
      }

      const template = node.value.replace(COLOR, (match, before, color) => `${before}\${${token(color)}}`);
      edited.overwrite(node.start, node.end, `\`${template.replace(/`/g, '\\`')}\``);
      return;
    }

    if (
      node.type === 'JSXAttribute' &&
      node.value?.type === 'StringLiteral' &&
      [...node.value.value.matchAll(COLOR)].length
    ) {
      const value = node.value.value;
      const matches = [...value.matchAll(COLOR)];
      const expression =
        matches.length === 1 && matches[0][2] === value.trim()
          ? token(matches[0][2])
          : `\`${value.replace(COLOR, (match, before, color) => `${before}\${${token(color)}}`)}\``;
      edited.overwrite(node.value.start, node.value.end, `{${expression}}`);
      return;
    }

    if (node.type === 'TemplateElement' && [...node.value.raw.matchAll(COLOR)].length) {
      edited.overwrite(
        node.start,
        node.end,
        node.value.raw.replace(COLOR, (match, before, color) => `${before}\${${token(color)}}`),
      );
    }
  });

  if (!Object.keys(colors).length) return { source, colors };
  let result = edited.toString();
  if (!importTokens) return { source: result, colors };
  if (
    !new RegExp(`\\b${LEGACY_COLORS}\\b[^.]`).test(
      result
        .split('\n')
        .filter((line) => line.startsWith('import'))
        .join('\n'),
    )
  ) {
    const lastImport = ast.program.body.filter((statement) => statement.type === 'ImportDeclaration').at(-1);
    const statement = `import { ${LEGACY_COLORS} } from "@constants/theme";`;
    result = lastImport
      ? `${result.slice(0, lastImport.end)}\n${statement}${result.slice(lastImport.end)}`
      : `${statement}\n\n${result}`;
  }

  return { source: result, colors };
};

/**
 * theme.js with `export const LEGACY_COLORS = { … }`: every colour the carried code used. One that reads the same in
 * dark (a brand or accent hue) keeps its literal, so code that does maths with it (an alpha suffix, an rgba helper of
 * an SDK) works as before; one that changes in dark is the CSS variable holding both values
 * (src/styles/legacy-colors.css). It goes before the palette, which may read it.
 */
export const withLegacyColors = (theme, colors, { changesInDark = () => true } = {}) => {
  if (!Object.keys(colors).length) return theme;
  const entries = Object.fromEntries(
    Object.keys(colors)
      .sort((left, right) => left.localeCompare(right))
      .map((name) => [name, quoteOf(changesInDark(colors[name]) ? `var(${legacyVariableOf(name)})` : colors[name])]),
  );
  if (new RegExp(`export const ${LEGACY_COLORS}\\b`).test(theme)) {
    return addEntries(theme, { name: LEGACY_COLORS, entries }).source;
  }

  const declaration = addEntries(`export const ${LEGACY_COLORS} = {};`, { name: LEGACY_COLORS, entries }).source;
  const block = `// The colours the legacy code used outside its theme, light and dark (src/styles/legacy-colors.css). Fold each\n// into the palette, then delete it.\n${declaration}\n\n`;
  const firstExport = theme.search(/^export /m);
  return firstExport < 0
    ? `${theme.trimEnd()}\n\n${block}`
    : `${theme.slice(0, firstExport)}${block}${theme.slice(firstExport)}`;
};

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

/** `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` and `rgba()` as `{ rgb: [r, g, b], alpha }`; anything else is null. */
export const parseColor = (color) => {
  const value = String(color).trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
  if (hex) {
    const digits = hex[1].length <= 4 ? [...hex[1]].map((digit) => digit + digit).join('') : hex[1];
    const channels = [0, 2, 4, 6].map((offset) => parseInt(digits.slice(offset, offset + 2), 16));
    return { rgb: channels.slice(0, 3), alpha: Number.isNaN(channels[3]) ? 1 : channels[3] / 255 };
  }

  const functional = /^rgba?\(([^)]*)\)$/i.exec(value);
  if (!functional) return null;
  const parts = functional[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) return null;
  return { rgb: parts.slice(0, 3), alpha: parts.length > 3 ? parts[3] : 1 };
};

const formatColor = ({ rgb, alpha }, rgbToHex) => {
  const channels = rgb.map((channel) => Math.round(clamp(channel, 0, 255)));
  return alpha >= 1 ? rgbToHex(channels) : `rgba(${channels.join(', ')}, ${Number(alpha.toFixed(3))})`;
};

/**
 * The dark counterpart of a colour the legacy code painted for a light page, reading the project's palettes:
 * a colour the light palette has maps to its dark value; a neutral flips its lightness onto the dark neutrals (with
 * their hue, so a tinted dark stays tinted); a pale tint of a hue becomes a deep one; a deep hue used as ink (darker than a mid accent) is lifted
 * so it reads on dark; translucent black and white overlays swap.
 */
export const darkVariantOf = (color, { light = {}, dark = {} }, helpers) => {
  const { hexToHsl, hslToRgb, rgbToHex, rgbToHsl } = helpers;
  const parsed = parseColor(color);
  if (!parsed) return color;

  const hex = rgbToHex(parsed.rgb.map((channel) => Math.round(channel)));
  const paletteKey = Object.keys(light).find(
    (key) => String(light[key]).toLowerCase() === hex.toLowerCase() && dark[key] && dark[key] !== light[key],
  );
  if (paletteKey && parsed.alpha >= 1) return dark[paletteKey];

  const [hue, saturation, lightness] = rgbToHsl(parsed.rgb);
  // Chroma, not HSL saturation, tells a grey: the cool greys of a light UI (#111827) have a high saturation but
  // almost no colour.
  const chroma = (Math.max(...parsed.rgb) - Math.min(...parsed.rgb)) / 255;
  const neutral = chroma < 0.06 || (chroma < 0.12 && lightness < 0.7);
  const groundHsl = dark.background ? hexToHsl(dark.background) : [220, 0.2, 0.07];
  const inkHsl = dark.textPrimary ? hexToHsl(dark.textPrimary) : [220, 0.2, 0.93];

  if (parsed.alpha < 1 && neutral) {
    // Shadows and scrims stay dark; light washes over a light page become light washes over a dark one.
    return lightness < 0.5 ? color : formatColor({ rgb: hslToRgb(groundHsl), alpha: parsed.alpha }, rgbToHex);
  }

  if (neutral) {
    const flipped = groundHsl[2] + (1 - lightness) * (inkHsl[2] - groundHsl[2]);
    const tone = flipped < 0.5 ? groundHsl : inkHsl;
    // Greys in the middle carry less of the tint than the ground and the ink (docs.sommatic.ai's muted text).
    const tint = 0.08 + (tone[1] - 0.08) * Math.abs(flipped - 0.5) * 2;
    return formatColor({ rgb: hslToRgb([tone[0], tint, flipped]), alpha: parsed.alpha }, rgbToHex);
  }

  if (lightness > 0.85) {
    return formatColor({ rgb: hslToRgb([hue, Math.min(saturation, 0.45), 0.17]), alpha: parsed.alpha }, rgbToHex);
  }

  if (lightness < 0.32) {
    return formatColor({ rgb: hslToRgb([hue, saturation, 0.7]), alpha: parsed.alpha }, rgbToHex);
  }

  return color;
};

/** The stylesheet that holds every legacy colour for light and dark: --ll-legacy-<token> on :root and on dark. */
export const legacyColorsStylesheet = (colors, palettes, helpers) => {
  const entries = Object.entries(colors)
    .filter(([, color]) => darkVariantOf(color, palettes, helpers) !== color)
    .sort(([left], [right]) => left.localeCompare(right));
  const block = (selector, valueOf) =>
    `${selector} {\n${entries.map(([token, color]) => `  ${legacyVariableOf(token)}: ${valueOf(color)};`).join('\n')}\n}`;
  return [
    '/* The colours the legacy code painted with, for light and dark (written by `link-loom migrate`). LEGACY_COLORS in',
    '   src/constants/theme.js reads them; fold each into the palette over time, then delete it. */',
    block(':root', (color) => color),
    '',
    block('[data-bs-theme="dark"]', (color) => darkVariantOf(color, palettes, helpers)),
    '',
  ].join('\n');
};

/** `${color}1a`, a hex alpha glued to a colour token, rewritten as color-mix so it works with a CSS variable too. */
export const hexAlphaToColorMix = (source, file, objects) => {
  const ast = parseSource(source, file);
  if (!ast) return source;
  const edited = new MagicString(source);
  const isToken = (expression) =>
    expression?.type === 'MemberExpression' && objects.includes(expression.object?.name ?? '');

  walkAst(ast, (node) => {
    if (node.type !== 'TemplateLiteral') return;
    node.expressions.forEach((expression, index) => {
      const next = node.quasis[index + 1];
      const alpha = /^([0-9a-fA-F]{2})(?![0-9a-zA-Z])/.exec(next?.value.raw || '');
      if (!alpha || !isToken(expression)) return;
      const percent = Math.round((parseInt(alpha[1], 16) / 255) * 1000) / 10;
      const head = source.slice(expression.start, expression.end);
      edited.overwrite(
        expression.start - 2,
        next.start + 2,
        `color-mix(in srgb, \${${head}} ${percent}%, transparent)`,
      );
    });
  });

  return edited.toString();
};

export const THEME_TOKENS = 'THEME_TOKENS';

// The palette keys whose light and dark values differ (the neutrals): the only reads that need the theme's variable.
export const MODE_DEPENDENT_KEYS = Object.freeze([
  'background',
  'surface',
  'surfaceMuted',
  'surfaceSecondary',
  'hover',
  'selected',
  'border',
  'borderStrong',
  'textPrimary',
  'textSecondary',
  'textTertiary',
  'textDisabled',
  'link',
  'headerIcon',
]);

/**
 * Reads of the palette's neutrals follow the theme: `THEME_COLORS.surface` becomes `THEME_TOKENS.surface` (the CSS
 * variable ThemeModeProvider writes for each key), since THEME_COLORS only ever holds the light values. The import
 * gains THEME_TOKENS; an import of THEME_COLORS nothing reads any more is left to the pruning that follows.
 */
export const toThemeTokens = (source, file, { importTokens = true } = {}) => {
  const ast = parseSource(source, file);
  if (!ast) return source;
  const edited = new MagicString(source);
  let rewritten = 0;
  walkAst(ast, (node, parent) => {
    if (node.type !== 'MemberExpression' || node.object?.name !== 'THEME_COLORS') return;
    // Brand, accent and state colours read the same in dark: they stay literal (maths on them keeps working).
    if (!MODE_DEPENDENT_KEYS.includes(node.property?.name ?? node.property?.value)) return;
    if (parent?.type === 'AssignmentExpression' && parent.left === node) return;
    edited.overwrite(node.object.start, node.object.end, THEME_TOKENS);
    rewritten += 1;
  });

  if (!rewritten) return source;
  const result = edited.toString();
  return importTokens ? addImport(result, { from: '@constants/theme', named: [THEME_TOKENS], file }) : result;
};

/** The string values of `export const <name> = { … }` in a module (a palette of theme.js), by key. */
export const paletteOf = (source, name) => {
  const ast = parseSource(source, 'theme.js');
  const declarator = (ast?.program.body || [])
    .filter((statement) => statement.type === 'ExportNamedDeclaration')
    .flatMap((statement) => statement.declaration?.declarations || [])
    .find((candidate) => candidate.id?.name === name);
  if (declarator?.init?.type !== 'ObjectExpression') return {};
  return Object.fromEntries(
    declarator.init.properties
      .filter((property) => property.type === 'ObjectProperty' && property.value.type === 'StringLiteral')
      .map((property) => [property.key.name ?? property.key.value, property.value.value]),
  );
};

/** The names a module exports as constants (the theme objects carried code may read colours from). */
export const exportedConstants = (source) => {
  const ast = parseSource(source, 'theme.js');
  return (ast?.program.body || [])
    .filter((statement) => statement.type === 'ExportNamedDeclaration')
    .flatMap((statement) => statement.declaration?.declarations || [])
    .map((declarator) => declarator.id?.name)
    .filter(Boolean);
};
