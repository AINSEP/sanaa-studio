import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { effectiveTokens, resolveToken } from '@jini-ai/theming';
import type { CraftEditorPage } from '@sanaa/contracts';
import { deckcraftPage } from '../../../features/deckcraft/manifest.js';
import { effectcraftPage } from '../../../features/effectcraft/manifest.js';
import { figcraftPage } from '../../../features/figcraft/manifest.js';
import { filmcraftPage } from '../../../features/filmcraft/manifest.js';
import { lightcraftPage } from '../../../features/lightcraft/manifest.js';
import { pdfcraftPage } from '../../../features/pdfcraft/manifest.js';
import { photocraftPage } from '../../../features/photocraft/manifest.js';
import { soundcraftPage } from '../../../features/soundcraft/manifest.js';
import { vectorcraftPage } from '../../../features/vectorcraft/manifest.js';
import { designcraftPage } from '@sanaa/designcraft/manifest';
import { materialcraftPage } from '@sanaa/materialcraft/manifest';
import { texturecraftPage } from '@sanaa/texturecraft/manifest';
import { editorPageCss } from '../appearance-build.js';
import { themeIds } from '../src/themes/preference.js';

type Tokens = Map<string, string>;
const sheet = (path: string) => readFile(new URL('../src/themes/' + path, import.meta.url), 'utf8');

/** The declarations of every block whose selector matches. */
function declarations(css: string, selector: RegExp): [string, string][] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, name]) => selector.test(name!.trim()))
    .flatMap(([, , body]) => [...body!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(match => [match[1]!, match[2]!.trim()] as [string, string]));
}

function channels(color: string): number[] {
  if (color === 'white') return [255, 255, 255];
  if (color === 'black') return [0, 0, 0];
  const mix = /^color-mix\(in srgb, (\S+) (\d+)%, (\S+)\)$/.exec(color);
  if (mix) {
    const [from, to, share] = [channels(mix[1]!), channels(mix[3]!), Number(mix[2]) / 100];
    return from.map((value, index) => value * share + to[index]! * (1 - share));
  }
  assert.match(color, /^#[0-9a-f]{6}$/i, 'a colour this test can read: ' + color);
  return [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16));
}

function luminance(color: string) {
  const [r, g, b] = channels(color).map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * r! + .7152 * g! + .0722 * b!;
}

function ratio(tokens: Tokens, text: string, background: string) {
  const [dark, light] = [text, background].map(name => luminance(resolveToken(tokens, name))).sort((a, b) => a - b);
  return (light! + .05) / (dark! + .05);
}

/* Text (and icons) on the backgrounds the style sheets put them on. Dim text is never drawn on
   "selected": selected rows and tabs switch their small text to the selected colour. */
const pairs: Record<string, string[]> = {
  '--fg': ['--surface', '--surface-2', '--surface-3', '--nav-active-bg', '--popover', '--accent-dim'],
  '--fg-strong': ['--surface', '--surface-2', '--popover'],
  '--fg-2': ['--surface', '--surface-2', '--surface-3', '--nav-active-bg', '--popover'],
  '--muted': ['--surface', '--surface-2', '--surface-3', '--popover', '--accent-dim'],
  '--nav-active-fg': ['--nav-active-bg'],
  '--primary-ink': ['--primary', '--primary-hover'],
  '--accent-text': ['--surface', '--surface-2', '--popover', '--accent-dim'],
  '--ok': ['--surface', '--surface-2', '--ok-bg'],
  '--danger': ['--surface', '--surface-2', '--surface-3', '--danger-bg'],
  '--warning': ['--surface', '--surface-2', '--surface-3'],
  '--chat-user-bubble-ink': ['--chat-user-bubble'],
  '--tooltip-fg': ['--tooltip-bg'],
};

/* Lines that mark the focused, selected or current item, on what they are drawn on. */
const marks: Record<string, string[]> = { '--focus-ring': ['--surface', '--surface-2'], '--selected-ring': ['--surface', '--surface-2'], '--nav-active-marker': ['--surface'] };

/** The pairs whose contrast is below `least`. */
function faint(tokens: Tokens, drawn: Record<string, string[]>, least: number) {
  return Object.entries(drawn).flatMap(([front, backgrounds]) => backgrounds
    .filter(background => ratio(tokens, front, background) < least)
    .map(background => front + ' on ' + background + ' ' + ratio(tokens, front, background).toFixed(2)));
}

function assertReadable(tokens: Tokens, where: string) {
  assert.deepEqual(faint(tokens, pairs, 4.5), [], where);
}

async function themeTokensFor(id: string, scheme: 'light' | 'dark'): Promise<Tokens> {
  const defaults = declarations(await sheet('bridge.css'), /^:where\(:root\)$/);
  return new Map([...defaults, ...effectiveTokens([await sheet(id + '/theme.css')], scheme)]);
}

for (const id of themeIds) test(id + ' keeps text at 4.5:1 in both schemes', async () => {
  for (const scheme of ['light', 'dark'] as const) assertReadable(await themeTokensFor(id, scheme), id + ' ' + scheme);
});

test('in light, Studio\'s own parts wear the page\'s grey at 4.5:1, under every theme', async () => {
  const css = await sheet('page-surface.css');
  for (const id of themeIds) {
    const page = await themeTokensFor(id, 'light');
    // Set on the shell, above the parts that use them, so they keep the page's own values.
    const shell = declarations(css, /^\.studio-shell$/).map(([name, value]) => [name, resolveToken(page, value.slice(4, -1))] as [string, string]);
    const tokens = new Map([...page, ...declarations(css, /\.studio-nav\b/), ...shell]);
    assert.equal(resolveToken(tokens, '--surface'), resolveToken(page, '--surface-2'));
    assertReadable(tokens, id + ' light');
    assert.deepEqual(faint(tokens, marks, 3), [], id + ' light marks');
  }
});

/* The editor-page rules for Studio's own parts in dark. They also dress the editor's frame in both schemes. */
const darkEditorParts = /^\.studio-shell(\.studio-shell)?\[data-editor-scheme="dark"\]\[data-editor="true"\]/;
/* The editor-page rules for the same parts in light, over an editor that turns light. */
const lightEditorParts = /(^|,\s*)\.studio-shell(\.studio-shell)?\[data-editor-scheme="light"\]\[data-editor="true"\]:not\(\[data-editor-dark\]\) :is\(/;

const lightEditors = Object.entries({
  deckcraftPage, designcraftPage, effectcraftPage, figcraftPage, filmcraftPage, lightcraftPage, materialcraftPage, pdfcraftPage, photocraftPage, soundcraftPage, texturecraftPage, vectorcraftPage,
}) satisfies [string, CraftEditorPage][];

test('on an editor page in light, Studio\'s own parts wear the editor\'s light colours at 4.5:1, under every theme accent', async () => {
  const sheets = [editorPageCss(await sheet('ember/theme.css')), await sheet('editor-surface.css')];
  const surface = sheets.flatMap(css => declarations(css, lightEditorParts));
  // An editor opened in light keeps its light parts when Studio turns dark.
  for (const id of themeIds) for (const scheme of ['light', 'dark'] as const) {
    const page = await themeTokensFor(id, scheme);
    for (const [editor, { light }] of lightEditors) {
      const inline: [string, string][] = [['--editor-light-surface', light.surface], ['--editor-light-field', light.field]];
      const tokens = new Map([...page, ...surface, ...inline]);
      assert.equal(resolveToken(tokens, '--surface'), light.surface);
      assertReadable(tokens, editor + ' under ' + id + ' ' + scheme);
      assert.deepEqual(faint(tokens, marks, 3), [], editor + ' marks under ' + id + ' ' + scheme);
      // The palest accent a person can pick.
      assertReadable(new Map([...tokens, ['--highlight', '#ffffff']]), editor + ' under ' + id + ' ' + scheme + ' with a white accent');
    }
  }
});

test('the page\'s light grey stays off the parts around an editor still open in dark', async () => {
  // These rules are as specific as the generated dark ones, so without the exclusion the later sheet would win.
  for (const rule of (await sheet('page-surface.css')).matchAll(/:root\[data-color-scheme="light"\] \.studio-shell[^,{]*/g)) {
    assert.match(rule[0], /:where\(:not\(\[data-editor-scheme="dark"\]\)\)|:not\(\[data-editor="true"\]\)/);
  }
});

test('over an editor that stays dark, Studio\'s own parts keep the app\'s light colours', async () => {
  const sheets = [editorPageCss(await sheet('ember/theme.css')), await sheet('editor-surface.css')];
  // A rule for those parts that is not limited to a scheme would reach them in light too.
  const anyScheme = /(^|,\s*)\.studio-shell(?![^,]*\[data-editor-scheme=)[^,]*\[data-editor="true"\] :is\([^)]*\.studio-nav\b/;
  assert.deepEqual(sheets.flatMap(css => declarations(css, anyScheme)), []);
});

test('the editor-page colours keep text at 4.5:1 for both editors, under every theme accent', async () => {
  const parts = darkEditorParts;
  const surface = [...declarations(editorPageCss(await sheet('ember/theme.css')), parts), ...declarations(await sheet('editor-surface.css'), parts)];
  const editors = { photocraft: ['#282828', '#202020'], pdfcraft: ['#262628', '#1c1c1e'] };
  for (const id of themeIds) for (const scheme of ['light', 'dark'] as const) {
    const page = await themeTokensFor(id, scheme);
    for (const [editor, [panel, field]] of Object.entries(editors)) {
      const inline: [string, string][] = [['--editor-surface', panel!], ['--editor-field', field!]];
      assertReadable(new Map([...page, ...surface, ...inline]), editor + ' under ' + id + ' ' + scheme);
    }
  }
});

test('an editor\'s own dim text colour replaces the theme\'s and stays at 4.5:1 on its mid-gray surfaces', async () => {
  const parts = darkEditorParts;
  const surface = [...declarations(editorPageCss(await sheet('ember/theme.css')), parts), ...declarations(await sheet('editor-surface.css'), parts)];
  const own: [string, string][] = [['--editor-surface', '#535353'], ['--editor-field', '#454545']];
  const plain = new Map([...surface, ...own]);
  assert.equal(resolveToken(plain, '--muted'), '#b2b2b2');
  const dimmed = new Map([...plain, ['--editor-dim', '#c8c8c8']]);
  assert.equal(resolveToken(dimmed, '--muted'), '#c8c8c8');
  for (const background of ['--surface', '--surface-2']) assert.ok(ratio(dimmed, '--muted', background) >= 4.5, background);
});
