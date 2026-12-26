// Added to every swept page: reads what is really painted there, then judges surfaces and text by it.
(() => {
  const ink = document.createElement('canvas');
  ink.width = 1; ink.height = 1;
  const context = ink.getContext('2d', { willReadFrequently: true });
  const gradientColour = /(?:rgba?|color|oklab|oklch|lab|lch|hsla?)\([^()]*\)|#[0-9a-f]{3,8}\b/gi;
  const none = new Set(['rgba(0, 0, 0, 0)', 'transparent']);
  const pictures = new Set(['IMG', 'VIDEO', 'CANVAS', 'PICTURE']);
  const textless = new Set(['SCRIPT', 'STYLE', 'OPTION', 'TEXTAREA', 'SELECT']);

  const luma = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const linear = value => value <= 10 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;
  const relative = ([red, green, blue]) => 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
  const ratio = (one, other) => {
    const [high, low] = [relative(one), relative(other)].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05);
  };
  const read = () => [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  const put = colour => { context.fillStyle = colour; context.fillRect(0, 0, 1, 1); };

  function opacityOf(element) {
    let value = 1;
    for (let node = element; node; node = node.parentElement) value *= Number(getComputedStyle(node).opacity);
    return value;
  }

  /** The stop of a gradient that leaves the lightest colour over what is already there. */
  function lightestStop(stops) {
    const below = context.getImageData(0, 0, 1, 1);
    let best = { light: -1, stop: stops[0] };
    for (const stop of stops) {
      context.putImageData(below, 0, 0);
      put(stop);
      const light = luma(read());
      if (light > best.light) best = { light, stop };
    }
    context.putImageData(below, 0, 0);
    return best.stop;
  }

  /** An element's own background: its colour and gradient stops, or nothing. */
  function fillOf(element) {
    const style = getComputedStyle(element);
    const stops = style.backgroundImage.includes('gradient(') ? style.backgroundImage.match(gradientColour) ?? [] : [];
    const colour = none.has(style.backgroundColor) ? null : style.backgroundColor;
    return colour || stops.length ? { colour, stops } : null;
  }

  /** Lay one element's own background over the pixel. False when it lays nothing. */
  function lay(element) {
    const fill = fillOf(element);
    const alpha = fill ? opacityOf(element) : 0;
    if (alpha === 0) return false;
    context.globalAlpha = alpha;
    if (fill.colour) put(fill.colour);
    if (fill.stops.length) put(lightestStop(fill.stops));
    context.globalAlpha = 1;
    return true;
  }

  /** The colour a stack of elements, bottom first, leaves; who gave it; and whether a picture is what shows. */
  function composite(stack) {
    context.globalAlpha = 1;
    put('#ffffff');
    let owner = null;
    let picture = null;
    for (const element of stack) {
      if (pictures.has(element.tagName) && opacityOf(element) > 0) picture = element;
      const before = read().join();
      if (!lay(element)) continue;
      picture = null;
      if (read().join() !== before) owner = element;
    }
    return { colour: read(), owner, picture };
  }

  const stackAt = (x, y) => document.elementsFromPoint(x, y).reverse();
  const chain = element => element ? [...chain(element.parentElement), element] : [];
  const name = element => {
    const classes = [...element.classList].slice(0, 3).map(value => '.' + value).join('');
    const type = element.getAttribute('type');
    return element.tagName.toLowerCase() + classes + (type ? '[type=' + type + ']' : '');
  };
  const describe = element => element.parentElement ? name(element.parentElement) + ' > ' + name(element) : name(element);
  const rgb = colour => 'rgb(' + colour.join(' ') + ')';

  function spread(start, length, limit) {
    const from = Math.max(start, 0) + 1;
    const to = Math.min(start + length, limit) - 1.5;
    if (to < from) return [];
    return [0, 0.25, 0.5, 0.75, 1].map(part => from + (to - from) * part);
  }

  /** The colour an element shows itself, at the first point where it is on top. */
  function shown(element) {
    const box = element.getBoundingClientRect();
    if (box.width < 3 || box.height < 3 || !fillOf(element)) return null;
    for (const x of spread(box.x, box.width, innerWidth)) {
      for (const y of spread(box.y, box.height, innerHeight)) {
        const painted = composite(stackAt(x, y));
        if (painted.owner === element && !painted.picture) return painted.colour;
      }
    }
    return null;
  }

  const allowedBy = (element, allowed) => allowed.find(entry => element.closest(entry.selector));

  function surfaces(reference, allowed) {
    const found = [];
    for (const element of document.querySelectorAll('body *')) {
      const colour = shown(element);
      if (!colour || luma(colour) <= luma(reference) + 1 || allowedBy(element, allowed)) continue;
      found.push({ kind: 'light surface', where: describe(element), detail: rgb(colour) + ' on page ' + rgb(reference) });
    }
    return found;
  }

  const inactive = element => !!element.closest(':disabled, [aria-disabled="true"], [inert]');
  const needed = style => {
    const size = parseFloat(style.fontSize);
    return size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
  };

  /** The stack under a point of this element, or nothing when something else is painted over it there. */
  function uncovered(element, x, y) {
    const stack = stackAt(x, y);
    const at = stack.lastIndexOf(element);
    if (at < 0) return null;
    const over = stack.slice(at + 1).filter(other => !element.contains(other));
    if (over.length && composite([...stack.slice(0, at + 1), ...over]).owner !== composite(stack.slice(0, at + 1)).owner) return null;
    return stack.slice(0, at + 1);
  }

  const painted = element => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });

  /** What is behind the middle of this text, or nothing when it does not show there. */
  function behind(element, box) {
    if (box.width < 2 || box.height < 2 || !painted(element)) return null;
    const stack = uncovered(element, box.x + box.width / 2, box.y + box.height / 2);
    const under = stack && composite(stack);
    return under && !under.picture ? under : null;
  }

  function judge({ element, box, style, text }) {
    // The composite leaves the background in the pixel, so the text colour lays straight over it.
    const under = behind(element, box);
    if (!under) return null;
    context.globalAlpha = opacityOf(element);
    put(element instanceof SVGElement ? style.fill : style.color);
    context.globalAlpha = 1;
    const value = ratio(read(), under.colour);
    const need = needed(getComputedStyle(element));
    if (value >= need) return null;
    const kind = inactive(element) ? 'faint inactive text' : 'faint text';
    return { kind, where: describe(element), detail: value.toFixed(2) + ':1 (needs ' + need + ') on ' + rgb(under.colour), text };
  }

  function textNode(node) {
    const element = node.parentElement;
    const text = node.textContent.trim();
    if (!text || !element || textless.has(element.tagName)) return null;
    const range = document.createRange();
    range.selectNodeContents(node);
    const [box] = range.getClientRects();
    return box ? judge({ element, box, style: getComputedStyle(element), text: text.slice(0, 40) }) : null;
  }

  function control(element) {
    const chosen = element.tagName === 'SELECT' ? element.selectedOptions[0]?.label : element.value;
    const text = chosen || element.placeholder;
    if (!text || ['checkbox', 'radio', 'range', 'color', 'file', 'hidden'].includes(element.type)) return null;
    const style = getComputedStyle(element, chosen ? null : '::placeholder');
    return judge({ element, box: element.getBoundingClientRect(), style, text: text.slice(0, 40) });
  }

  function texts() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) found.push(textNode(node));
    for (const element of document.querySelectorAll('input, textarea, select')) found.push(control(element));
    return found.filter(Boolean);
  }

  /** `light` also lists every surface lighter than the page (the open editor, else the page area). */
  window.studioScan = ({ light, allowed }) => {
    // Overlays that let clicks through still paint; make them count while reading.
    const hits = document.createElement('style');
    hits.textContent = '* { pointer-events: auto !important }';
    document.head.append(hits);
    try {
      const page = document.querySelector('.studio-editor[data-active="true"]') ?? document.querySelector('.studio-main') ?? document.body;
      const reference = composite(chain(page)).colour;
      return [...(light ? surfaces(reference, allowed) : []), ...texts()];
    } finally {
      hits.remove();
    }
  };
})();
