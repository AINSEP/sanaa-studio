import { mediaKindOf, type Asset } from '@sanaa/contracts';

export function metadataNotice(mime: Asset['mime']) {
  return 'Sanaa could not remove metadata from this ' + mediaKindOf(mime) + ' file. It was saved with its metadata.';
}
