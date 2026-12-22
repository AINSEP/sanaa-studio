import { createRequire } from 'node:module';
import { join } from 'node:path';
import { repository } from './files.mjs';

// A person chatting with Studio has its window open, and the live editors only work in one. Playwright is not a
// dependency of this repository, so the window opens only where it is installed (CRAFT_E2E_PAGE=0 turns it off).
const software = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

function playwright() {
  if (process.env.CRAFT_E2E_PAGE === '0') return undefined;
  try { return createRequire(join(repository, 'package.json'))('playwright'); }
  catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return undefined;
    throw error;
  }
}

/** Opens Studio in a headless browser and returns how to close it, or nothing when there is no browser here. */
export async function openPage(url) {
  const browsers = playwright();
  if (!browsers) return undefined;
  const browser = await browsers.chromium.launch({ args: software });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto(url, { waitUntil: 'load' });
    await page.getByRole('main').first().waitFor({ timeout: 20_000 });
    return () => browser.close();
  } catch (error) {
    await browser.close();
    throw error;
  }
}
