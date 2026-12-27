import { z } from 'zod';
import type { ElectronUpdater } from '@jini-ai/desktop-host/electron/updates';

const repository = 'AINSEP/sanaa-studio';
const releases = z.array(z.object({
  tag_name: z.string(), draft: z.boolean(), prerelease: z.boolean(), assets: z.array(z.object({ name: z.string() })),
}));
const desktopTag = /^desktop-v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const versions = new Intl.Collator('en', { numeric: true });

export async function findDesktopRelease({ fetcher, metadata, listing }: {
  fetcher: typeof fetch; metadata: string; listing: URL;
}) {
  const url = new URL(listing);
  const signal = AbortSignal.timeout(15_000);
  let newest: string | undefined;
  for (let page = 1; ; page++) {
    url.searchParams.set('page', String(page));
    url.searchParams.set('per_page', '100');
    const result = await fetcher(url, { signal, redirect: 'error' });
    if (!result.ok) throw new Error('The desktop release list could not be loaded.');
    const entries = releases.parse(await result.json());
    newest = newestDesktopTag(entries, { metadata, newest });
    if (entries.length < 100) return newest;
  }
}

function newestDesktopTag(entries: z.output<typeof releases>, { metadata, newest }: { metadata: string; newest?: string }) {
  for (const release of entries) {
    const tag = release.tag_name;
    if (release.draft || release.prerelease || !desktopTag.test(tag)) continue;
    if (!release.assets.some(asset => asset.name === metadata)) continue;
    if (!newest || versions.compare(tag, newest) > 0) newest = tag;
  }
  return newest;
}

type FeedUpdater = Pick<ElectronUpdater, 'checkForUpdates'> & {
  setFeedURL(options: { provider: 'generic'; url: string; channel: string }): void;
};
const studioFeed = {
  listing: new URL('https://api.github.com/repos/' + repository + '/releases'),
  assets: new URL('https://github.com/' + repository + '/releases/download/'),
};

export function checkDesktopFeed({ updater, platform, arch, fetcher }: {
  updater: FeedUpdater; platform: NodeJS.Platform; arch: string; fetcher: typeof fetch;
}, source = studioFeed) {
  const channel = platform === 'darwin' ? 'latest-' + arch : 'latest';
  const suffix = platform === 'darwin' ? '-mac' : platform === 'linux' ? '-linux' : '';
  return async () => {
    const tag = await findDesktopRelease({ fetcher, metadata: channel + suffix + '.yml', listing: source.listing });
    if (!tag) return null;
    // Only this repository and a validated desktop tag can supply the feed. The native updater verifies the download.
    updater.setFeedURL({ provider: 'generic', url: new URL(tag + '/', source.assets).href, channel });
    return updater.checkForUpdates();
  };
}
