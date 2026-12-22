const forbidden = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch)\(|font-family\s*:[^;{}]+|\bfont\s*:(?!\s*inherit\b)(?![^;{}]*var\(--font-)[^;{}]+/i;
// Only a whole value taken from a token is allowed; a fallback list after var() is still a hard-coded font.
const tokenFamily = /font-family\s*:\s*var\([^()]*\)\s*(?=[;}]|$)/g;

// Translucent black is the neutral shade behind shadows and dialog backdrops in every theme.
const shade = /rgb\(0 0 0 \/ [\d.]+%?\)/g;

/** True when a stylesheet outside the themes names a color or font that did not come from a theme token. */
export function hasHardcodedStyle(css) {
  return forbidden.test(css.replace(tokenFamily, '').replace(shade, ''));
}
