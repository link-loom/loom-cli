import { hexToHsl, hslToRgb, rgbToHex, rgbToHsl } from '@link-loom/devkit';

import {
  colorsToTokens,
  darkVariantOf,
  hexAlphaToColorMix,
  legacyColorsStylesheet,
  toThemeTokens,
  withLegacyColors,
} from '../src/colors.js';

const HELPERS = { hexToHsl, hslToRgb, rgbToHex, rgbToHsl };
const PALETTES = {
  light: { surface: '#ffffff', textPrimary: '#1b2233', background: '#eff3f9' },
  dark: { surface: '#1b1722', textPrimary: '#eeecf3', background: '#110e16' },
};

describe('colours to tokens', () => {
  it('reads every colour literal from the theme, alone or inside a string', () => {
    const source = [
      'import { Box } from "@mui/material";',
      '',
      'export default function Swatch() {',
      '  const border = `1px solid #dddddd`;',
      '  return <Box sx={{ color: "#838790", boxShadow: "0 2px 4px rgba(0, 0, 0, 0.2)" }} href="/items#add-gemstone" />;',
      '}',
      '',
    ].join('\n');
    const { source: rewritten, colors } = colorsToTokens(source, 'Swatch.jsx');

    expect(rewritten).toContain('import { LEGACY_COLORS } from "@constants/theme";');
    expect(rewritten).toContain('const border = `1px solid ${LEGACY_COLORS.hexdddddd}`;');
    expect(rewritten).toContain('color: LEGACY_COLORS.hex838790');
    expect(rewritten).toContain('boxShadow: `0 2px 4px ${LEGACY_COLORS.rgba0000_2}`');
    expect(rewritten).toContain('href="/items#add-gemstone"');
    expect(colors).toEqual({ hexdddddd: '#dddddd', hex838790: '#838790', rgba0000_2: 'rgba(0, 0, 0, 0.2)' });
    const theme = withLegacyColors('export const THEME_COLORS = {};\n', colors);
    expect(theme).toContain('  hex838790: "var(--ll-legacy-hex838790)",');
    expect(theme.indexOf('LEGACY_COLORS')).toBeLessThan(theme.indexOf('THEME_COLORS'));
  });
});

describe('legacy colours in dark', () => {
  it('maps palette colours exactly, flips greys onto the tinted dark, deepens pale tints and lifts deep ink', () => {
    const dark = (color) => darkVariantOf(color, PALETTES, HELPERS);

    expect(dark('#ffffff')).toBe('#1b1722');
    expect(hexToHsl(dark('#f7f7f8'))[2]).toBeLessThan(0.12);
    expect(hexToHsl(dark('#111827'))[2]).toBeGreaterThan(0.8);
    expect(hexToHsl(dark('#e7f7ef'))[2]).toBeLessThan(0.2);
    expect(hexToHsl(dark('#3a2e4f'))[2]).toBeGreaterThan(0.6);
    expect(dark('rgba(0, 0, 0, 0.2)')).toBe('rgba(0, 0, 0, 0.2)');
    expect(dark('rgba(255, 255, 255, 0.8)')).toBe('rgba(17, 14, 22, 0.8)');
  });

  it('writes every legacy colour for light and dark', () => {
    const css = legacyColorsStylesheet({ hexffffff: '#ffffff' }, PALETTES, HELPERS);

    expect(css).toContain(':root {\n  --ll-legacy-hexffffff: #ffffff;\n}');
    expect(css).toContain('[data-bs-theme="dark"] {\n  --ll-legacy-hexffffff: #1b1722;\n}');
  });

  it('reads the neutrals through THEME_TOKENS, leaves brand colours literal, and turns a glued hex alpha into color-mix', () => {
    const source = [
      'import { THEME_COLORS } from "@constants/theme";',
      '',
      'export const tint = {',
      '  color: THEME_COLORS.textPrimary,',
      '  accent: THEME_COLORS.brandPrimary,',
      '  background: `${THEME_COLORS.surface}1a`,',
      '};',
      '',
    ].join('\n');
    const tokens = toThemeTokens(source, 'tint.js');

    expect(tokens).toContain('import { THEME_COLORS, THEME_TOKENS } from "@constants/theme";');
    expect(tokens).toContain('color: THEME_TOKENS.textPrimary');
    expect(tokens).toContain('accent: THEME_COLORS.brandPrimary');
    expect(hexAlphaToColorMix(tokens, 'tint.js', ['THEME_TOKENS'])).toContain(
      'color-mix(in srgb, ${THEME_TOKENS.surface} 10.2%, transparent)',
    );
  });

  it('keeps a colour that reads the same in dark literal, and makes a variable of one that changes', () => {
    const changesInDark = (color) => darkVariantOf(color, PALETTES, HELPERS) !== color;
    const theme = withLegacyColors(
      'export const THEME_COLORS = {};\n',
      { hex06b6d4: '#06B6D4', hexf3f4f6: '#f3f4f6' },
      { changesInDark },
    );

    expect(theme).toContain('hex06b6d4: "#06B6D4"');
    expect(theme).toContain('hexf3f4f6: "var(--ll-legacy-hexf3f4f6)"');
    expect(legacyColorsStylesheet({ hex06b6d4: '#06B6D4' }, PALETTES, HELPERS)).not.toContain('hex06b6d4');
  });
});

describe('colours that code computes with', () => {
  it('leaves the hex literals of a module that reads their digits', () => {
    const source = [
      'const INK = "#1c1a22";',
      'const rgbOf = (hex) => [0, 2, 4].map((at) => parseInt(hex.replace("#", "").slice(at, at + 2), 16));',
      'export const inkFor = () => rgbOf(INK);',
      '',
    ].join('\n');

    expect(colorsToTokens(source, 'notes.utils.js')).toEqual({ source, colors: {} });
  });
});
