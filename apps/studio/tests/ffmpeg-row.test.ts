import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import type { FFmpegStatus } from '@sanaa/contracts';
import { openh264 } from '@sanaa/ffmpeg/openh264';
import { dictionaries } from '../src/i18n.js';
import { FFmpegRow } from '../src/modules/FFmpegRow.js';
import { createApi } from '../src/shared/api.js';

const invoke = async () => assert.fail('Rendering the row must not start a tool');
const session = { api: createApi(fetch), stamp: 0, invoke };

function row(status: FFmpegStatus | undefined, state: { failed?: boolean; installing?: boolean } = {}) {
  return renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en',
    children: createElement(FFmpegRow, { session, useFFmpegHook: () => ({
      status, failed: !!state.failed, installing: !!state.installing, install: async () => undefined, recheck: () => undefined,
      switching: false, setOpenH264: async () => undefined,
    }) }),
  }));
}
const absent: FFmpegStatus = { ready: false, missing: ['ffmpeg', 'ffprobe'], installerAvailable: true };
const install = /<button[^>]*>Install FFmpeg<\/button>/;

test('a missing FFmpeg offers the install', () => {
  const html = row(absent);
  assert.match(html, /Not installed/);
  assert.match(html, install);
});

test('Studio’s installed build shows its version and offers no download', () => {
  const html = row({ ready: true, missing: [], installerAvailable: true, source: 'package', version: '9.1' });
  assert.match(html, />Installed</);
  assert.match(html, /Version 9\.1|Version<!-- --> <!-- -->9\.1/);
  assert.doesNotMatch(html, /<button/);
});

test('an FFmpeg found on PATH still offers Studio’s own copy', () => {
  const html = row({ ready: true, missing: [], installerAvailable: true, source: 'PATH', version: '7.0' });
  assert.match(html, /Some features need Studio’s own copy/);
  assert.match(html, install);
});

test('without a verified download there is nothing to install, only a recheck', () => {
  const html = row({ ...absent, installerAvailable: false });
  assert.match(html, /no verified FFmpeg download for this computer/);
  assert.doesNotMatch(html, install);
  assert.match(html, /<button[^>]*>Recheck<\/button>/);
});

test('the row says which work still needs an FFmpeg on this computer', () => {
  const own: FFmpegStatus = { ready: true, missing: [], installerAvailable: true, source: 'package' };
  assert.match(row(own), /libass/);
  assert.doesNotMatch(row(own), /libx264/);
  assert.match(row({ ...own, mp4: 'computer' }), /MP4 is made with the FFmpeg on this computer/);
  assert.match(row({ ...own, unavailable: ['encode', 'proxy'] }), /Making MP4 needs an FFmpeg with libx264/);
});

test('a running install cannot be started twice', () => {
  assert.match(row(absent, { installing: true }), /<button[^>]*disabled=""[^>]*>Installing…<\/button>/);
});

test('the optional codec can be turned off and on, beside Cisco’s credit line', () => {
  const own: FFmpegStatus = { ready: true, missing: [], installerAvailable: true, source: 'package' };
  const download = /<button[^>]*>Download OpenH264<\/button>/;
  assert.doesNotMatch(row(own), /OpenH264/);
  const on = row({ ...own, openh264: { enabled: true, installed: true, usable: true } });
  assert.match(on, /role="checkbox"[^>]*aria-checked="true"|type="checkbox"[^>]*checked=""|aria-checked="true"[^>]*role="checkbox"/);
  assert.ok(on.includes(openh264.credit));
  assert.doesNotMatch(on, download);
  const off = row({ ...own, openh264: { enabled: false, installed: false, usable: false } });
  assert.ok(off.includes(openh264.credit));
  assert.doesNotMatch(off, download);
  const missing = row({ ...own, openh264: { enabled: true, installed: false, usable: false, message: 'The download failed.' } });
  assert.match(missing, download);
  assert.match(missing, /The download failed\./);
});

test('the MP4 limit names OpenH264 only while turning it on or downloading it would help', () => {
  const limit = (enabled: boolean, installed: boolean) => row({ ready: true, missing: [], installerAvailable: true, source: 'package',
    unavailable: ['encode'], openh264: { enabled, installed, usable: false } });
  assert.match(limit(true, false), /needs OpenH264 downloaded, or an FFmpeg with libx264/);
  assert.match(limit(false, true), /needs OpenH264 turned on, or an FFmpeg with libx264/);
  assert.match(limit(false, false), /needs OpenH264 turned on and downloaded, or an FFmpeg with libx264/);
  assert.match(limit(true, true), /Making MP4 needs an FFmpeg with libx264/);
});

