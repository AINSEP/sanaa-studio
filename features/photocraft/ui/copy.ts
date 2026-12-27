/** The panel's words, all English keys in Studio's `en.json`. */
export function photoCopy(t: (key: string) => string) {
  return {
    brightness: t('Brightness'), contrast: t('Contrast'), saturation: t('Saturation'),
    apply: t('Apply'), reset: t('Reset'), preview: t('Adjustment preview'),
    crop: t('Crop'), resize: t('Resize'), export: t('Export copy'),
    x: t('Left'), y: t('Top'), width: t('Width'), height: t('Height'), format: t('Format'), quality: t('Quality'),
    cropBounds: t('Enter whole pixel offsets and positive crop dimensions that fit inside the image, up to 16,384 pixels per side and 268 million pixels total.'),
    noImage: t('Select one image layer to adjust it.'),
    missing: t('This image is missing from the Library. Relink it before editing.'),
    checking: t('Checking PhotoCraft…'),
    unavailable: t('PhotoCraft is not available on this computer yet.'),
    running: t('Saving a new image…'),
    done: t('Saved as a new Library image. The original is unchanged.'),
    errorReference: t('Error reference:'),
    failed: t('PhotoCraft could not finish this edit.'),
    cancelled: t('The edit was cancelled.'),
    cancel: t('Cancel edit'),
    hint: t('Sliders preview here. Apply saves a new Library image.'),
  };
}
export type PhotoCopy = ReturnType<typeof photoCopy>;
