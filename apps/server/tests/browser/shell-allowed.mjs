/**
 * The only surfaces that may be lighter than the page in light mode, and why. Each is content whose colour is the
 * user's or the artwork's own, never a part of Studio. Add by name, with a reason.
 */
export const allowedSurfaces = [
  { selector: '.media-preview', reason: 'A picture: the thumbnail of a Library file.' },
  { selector: '.brand-swatches', reason: 'Colour swatches: the colours of a brand kit.' },
  { selector: 'input[type="color"]', reason: 'A colour swatch: the native colour picker.' },
  { selector: '.appearance-preview', reason: 'A picture of a theme, drawn in that theme\'s own colours.' },
];
