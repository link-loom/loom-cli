import { withLegacyPalette } from '../src/theme.js';

describe('legacy palette', () => {
  it('keeps the legacy light colours for the keys both palettes have, and leaves the rest and the dark one', () => {
    const current = [
      'export const THEME_COLORS = {',
      '  brandPrimary: "#3a2e4f",',
      '  textSecondary: "#515d72",',
      '  textTertiary: "#737f94",',
      '};',
      '',
      'export const THEME_COLORS_DARK = {',
      '  textSecondary: "#beb9c7",',
      '};',
      '',
    ].join('\n');
    const legacy =
      'export const THEME_COLORS = {\n  brandPrimary: "#3A2E4F",\n  textSecondary: "#6B7280",\n  purple: "#7c3aed",\n};\n';

    const { source, kept } = withLegacyPalette(current, legacy);

    expect(kept).toEqual(['textSecondary']);
    expect(source).toContain('  textSecondary: "#6B7280",\n  textTertiary: "#737f94",');
    expect(source).toContain('export const THEME_COLORS_DARK = {\n  textSecondary: "#beb9c7",');
  });
});
