// Colour themes. Each theme tints the whole page (background, text, lines) and
// sets the accent, for the dark and the light look. The custom theme is built
// from one picked colour the same way. Shared by site, admin and build: no DOM.

// [id, name, short description, accent as OKLCH [L, C, H], tint of the greys]
export const THEMES = [
  ['canyon', 'Canyon Clay', 'Gebrannter Ton auf warmem Anthrazit', [0.68, 0.150, 42], 0.010],
  ['fjord', 'Fjord Blue', 'Kühles Stahlblau, Grau wie Schiefer', [0.72, 0.085, 238], 0.014],
  ['olive', 'Olive Grove', 'Gedecktes Olivgrün mit Leinen-Tönen', [0.76, 0.100, 122], 0.012],
  ['rose', 'Desert Rose', 'Staubiges Rosé auf warmem Sand', [0.75, 0.085, 16], 0.012],
  ['saffron', 'Saffron Gold', 'Safrangelb auf tiefem Espresso', [0.81, 0.135, 80], 0.014],
];
export const DEFAULT_THEME = 'canyon';
export const DEFAULT_CUSTOM = '#4f8a8b';

// ---------------------------------------------------------------- colour math (OKLab, sRGB)
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => v / 255);
}
export function rgbToHex(rgb) {
  return '#' + rgb.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
}

function oklchToLinear([L, C, H]) {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}
const inGamut = rgb => rgb.every(v => v >= -1e-4 && v <= 1 + 1e-4);

// OKLCH to hex; lowers chroma until the colour fits into sRGB.
export function oklch(L, C, H) {
  let c = C;
  let rgb = oklchToLinear([L, c, H]);
  for (let i = 0; i < 40 && !inGamut(rgb); i++) { c *= 0.93; rgb = oklchToLinear([L, c, H]); }
  return rgbToHex(rgb.map(gam));
}

export function hexToOklch(hex) {
  const [r, g, b] = hexToRgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363020432 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  const C = Math.hypot(A, B);
  const H = C < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return [L, C, H];
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ---------------------------------------------------------------- palettes
// Lightness steps of the greys; the tint gives them the theme's hue.
const STEPS = {
  dark: { bg: 0.165, 'bg-2': 0.2, 'bg-3': 0.24, line: 0.285, faint: 0.44, mute: 0.7, ink: 0.935 },
  light: { bg: 0.955, 'bg-2': 0.922, 'bg-3': 0.885, line: 0.855, faint: 0.73, mute: 0.49, ink: 0.19 },
};

// Text on the page must stay readable: the accent is moved in lightness until
// it reaches 4.5:1 against the background (WCAG AA for normal text).
function fitAccent([L, C, H], bg, dark) {
  let l = dark ? L : Math.min(L, 0.62);
  let hex = oklch(l, C, H);
  for (let i = 0; i < 60 && contrast(hex, bg) < 4.5; i++) {
    l += dark ? 0.01 : -0.01;
    hex = oklch(l, C, H);
  }
  return hex;
}

function build(accent, hue, tint) {
  const out = {};
  for (const mode of ['dark', 'light']) {
    const dark = mode === 'dark';
    const p = {};
    const t = dark ? tint * 1.4 : tint * 0.7; // light greys show a tint much more than dark ones
    for (const [k, L] of Object.entries(STEPS[mode])) p[k] = oklch(L, k === 'ink' ? t * 0.5 : t, hue);
    p.accent = fitAccent(accent, p.bg, dark);
    // text on accent-coloured buttons: whichever of the two ends reads better
    const ends = [dark ? p.bg : p.ink, dark ? oklch(0.985, tint * 0.4, hue) : p.bg];
    p['accent-ink'] = contrast(ends[0], p.accent) >= contrast(ends[1], p.accent) ? ends[0] : ends[1];
    out[mode] = p;
  }
  return out;
}

const isHex = v => /^#[0-9a-f]{6}$/i.test(v || '');

// design: { palette, custom } from the settings.
export function palette(design = {}) {
  if (design.palette === 'custom' && isHex(design.custom)) {
    const [L, C, H] = hexToOklch(design.custom);
    // greys get a whisper of the picked hue; a grey pick stays neutral
    return build([L, C, H], H, Math.min(0.016, C * 0.12));
  }
  const t = THEMES.find(x => x[0] === design.palette) || THEMES.find(x => x[0] === DEFAULT_THEME);
  return build(t[3], t[3][2], t[4]);
}

// CSS for both looks. --accent-custom (pack or folder colour) still wins.
export function paletteCss(design) {
  const p = palette(design);
  const block = (mode, sel) => `${sel}{${Object.entries(p[mode]).map(([k, v]) => k === 'accent' ? `--accent:var(--accent-custom,${v})` : `--${k}:${v}`).join(';')};--scrim:${p[mode].bg}c4}`;
  return block('dark', "[data-theme='dark']") + block('light', "[data-theme='light']");
}
