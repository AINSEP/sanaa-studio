import { migrations as project } from '@sanaa/project';
import { mountProject } from './slices/project.js';
import { migrations as chat } from '@sanaa/chat';
import { mountChat } from './slices/chat.js';
import { migrations as library } from '@sanaa/media-library';
import { migrations as canvas } from '@sanaa/canvas';
import { migrations as video } from '@sanaa/video';
import { mountLibrary } from './slices/media-library.js';
import { mountCanvas } from './slices/canvas.js';
import { mountVideo } from './slices/video.js';

import { migrations as brands } from '@sanaa/brand-kit';
import { migrations as fonts } from '@sanaa/fonts';
import { mountBrands } from './slices/brand-kit.js';
import { mountFonts } from './slices/fonts.js';

export const slices = {
  'media-library': { mount: mountLibrary, migrations: library },
  canvas: { mount: mountCanvas, migrations: canvas },
  project: { mount: mountProject, migrations: project },
  video: { mount: mountVideo, migrations: video },
  fonts: { mount: mountFonts, migrations: fonts },
  'brand-kit': { mount: mountBrands, migrations: brands },
  chat: { mount: mountChat, migrations: chat },
};
