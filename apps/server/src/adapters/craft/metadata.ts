import { rasterMime, type Asset, type StudioSettings } from '@sanaa/contracts';
import { metadataNotice } from '@sanaa/craft/metadata';
import { locationSafeCopy, type FilingCopy } from '../images/filing.js';

/** Raster output always follows the owner's existing photo location setting. */
export function privateMetadataCopy(input: {
  path: string; directory: string; mime: Asset['mime']; settings: StudioSettings;
}): Promise<FilingCopy & { notice?: string }> {
  const { path, directory, mime, settings } = input;
  if (rasterMime.safeParse(mime).success) return locationSafeCopy({ path, directory, keepLocation: settings.keepLocation });
  return Promise.resolve({ path, dispose: async () => {}, notice: settings.stripMetadata ? metadataNotice(mime) : undefined });
}
