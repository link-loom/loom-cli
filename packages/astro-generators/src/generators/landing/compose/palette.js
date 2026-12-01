import { mixColors, normalizeHex, shiftLightness } from '@link-loom/devkit';

/** The Mi Retail landing's accent family, exactly, for the default coral. */
const DEFAULT_ACCENT = Object.freeze({
  accent: '#f0655c',
  accentDeep: '#d94c43',
  accentSoft: '#f68d86',
  accentTint: '#fde5e3',
});

const accentFamily = (accent) =>
  accent === DEFAULT_ACCENT.accent
    ? DEFAULT_ACCENT
    : {
        accent,
        accentDeep: shiftLightness(accent, -0.08),
        accentSoft: mixColors(accent, '#ffffff', 0.75),
        accentTint: mixColors(accent, '#ffffff', 0.17),
      };

/** The brand block of _tokens.scss: brand anchors, the accent family and the call-to-action pill. */
export const landingPalette = ({ primaryColor, secondaryColor, accentColor, ctaColor }) => {
  const cta = normalizeHex(ctaColor);
  return {
    brand: normalizeHex(primaryColor),
    brandAlt: normalizeHex(secondaryColor),
    ...accentFamily(normalizeHex(accentColor)),
    cta,
    ctaDark: cta === '#131316' ? '#000000' : shiftLightness(cta, -0.08),
  };
};

const FONT_WEIGHTS = Object.freeze({ display: '300;400;600;700', body: '300;400;500', mono: '400;500;600' });

/** The web font that draws Simplified Chinese when the site speaks it; the system's CJK fonts come before it. */
export const CJK_FONT = Object.freeze({ family: 'Noto Sans SC', weights: '400;500;700' });

/** The fallbacks the sans and display stacks add for Chinese: macOS and iOS, the web font, Windows. */
export const CJK_FALLBACKS = Object.freeze(["'PingFang SC'", `'${CJK_FONT.family}'`, "'Microsoft YaHei'"]);

/** The Google Fonts stylesheet for the three families, and Noto Sans SC when the site has Chinese (`cjk`). */
export const fontsHref = (fonts, { cjk = false } = {}) => {
  const families = [
    [fonts.display, FONT_WEIGHTS.display],
    [fonts.body, FONT_WEIGHTS.body],
    [fonts.mono, FONT_WEIGHTS.mono],
    ...(cjk ? [[CJK_FONT.family, CJK_FONT.weights]] : []),
  ]
    .filter(([family], index, list) => list.findIndex(([other]) => other === family) === index)
    .map(([family, weights]) => `family=${family.trim().replace(/\s+/g, '+')}:wght@${weights}`);
  return `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`;
};
