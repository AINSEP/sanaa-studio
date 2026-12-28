import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'smol-toml';
import { createStartupTheme as designcraft } from '@sanaa/designcraft/ui';
import { createStartupTheme as materialcraft } from '@sanaa/materialcraft/ui';
import { createStartupTheme as texturecraft } from '@sanaa/texturecraft/ui';
import { editEditorJson } from '../src/editor-frame/settings-format.js';
import { startingSettings } from '../src/editor-frame/startup-theme.js';

const themes = {
  designcraft: designcraft(editEditorJson), materialcraft: materialcraft(parse), texturecraft: texturecraft(editEditorJson),
};

test('an editor without saved settings starts in Studio\'s light, and its own dark needs no write', () => {
  for (const [id, theme] of Object.entries(themes)) {
    const light = startingSettings(theme, null, 'light');
    assert.equal(theme.read(light ?? null), 'light', id);
    assert.equal(startingSettings(theme, null, 'dark'), null, id);
  }
});

test('only the appearance changes in saved settings', () => {
  const texture = '{ "uv_zoom": 1.50,\n  "prefs": { "brightness": "dark", "autosave": false } }';
  assert.equal(startingSettings(themes.texturecraft, texture, 'light'), texture.replace('"dark"', '"light"'));
  const design = '{"themeMigrated":true, "appTheme":{"mode":"dark","motion":"reduced"}}';
  assert.equal(startingSettings(themes.designcraft, design, 'light'), design.replace('"dark"', '"light"'));
  const material = '# mine\n[prefs]\nui_scale = 1.1\n\n[prefs.appearance]\nmode = "dark" # night\n\n[prefs.appearance.theme]\nlight = "craft.pro"\ndark = "craft.artcraft"\n\n[recent]\nmode = "dark"\n';
  assert.equal(startingSettings(themes.materialcraft, material, 'light'), material.replace('mode = "dark" # night', 'mode = "light" # night'));
});

test('a shade the owner picked that already suits Studio stays', () => {
  for (const [shade, scheme] of [['mediumLight', 'light'], ['dark', 'dark']] as const) {
    const saved = JSON.stringify({ prefs: { brightness: shade } });
    assert.equal(startingSettings(themes.texturecraft, saved, scheme), saved);
  }
});

test('settings of an unexpected shape are left alone', () => {
  assert.equal(startingSettings(themes.texturecraft, '{"prefs":[]}', 'light'), undefined);
  assert.equal(startingSettings(themes.designcraft, '[]', 'light'), undefined);
  assert.equal(startingSettings(themes.materialcraft, 'note = """\n[prefs.appearance]\n"""\n', 'light'), undefined);
});

test('MaterialCraft is given a shortcut for Close all, and one the owner chose stays', () => {
  const prepare = themes.materialcraft.prepare!;
  assert.equal(prepare(null), '[shortcutOverrides]\n"ui.closeAll" = "Ctrl+Alt+Shift+K"\n');
  const others = 'a = 1\n[shortcutOverrides]\n"ui.about" = "Ctrl+J"\n';
  assert.equal(prepare(others), 'a = 1\n[shortcutOverrides]\n"ui.closeAll" = "Ctrl+Alt+Shift+K"\n"ui.about" = "Ctrl+J"\n');
  const own = '[shortcutOverrides]\n"ui.closeAll" = "Ctrl+J"\n';
  assert.equal(prepare(own), own);
});
