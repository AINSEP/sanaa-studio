import type { EditorStep } from '@sanaa/contracts';

/** What the browser suite does in each module's editor page. */
export type EditorCase = {
  id: string; namespace: string;
  /** The generated sample opened from the Library, or none when the editor starts with a document of its own. */
  sample?: string;
  steps?: readonly EditorStep[];
  /** The type and ending the saved document has in the Library. */
  saved?: { mime: string; name: RegExp };
};
const project = 'application/x-craft-project';

export const editorCases: readonly EditorCase[] = [
  { id: 'photocraft', namespace: 'photo', sample: 'still.png', steps: [{ command: 'image.adjustments.invert', params: {} }],
    saved: { mime: 'image/vnd.adobe.photoshop', name: /\.psd$/ } },
  { id: 'pdfcraft', namespace: 'pdf', sample: 'page.pdf', steps: [{ command: 'page.rotate', params: { pages: [1], degrees: 90 } }],
    saved: { mime: 'application/pdf', name: /\.pdf$/ } },
  { id: 'deckcraft', namespace: 'deck', steps: [{ command: 'slide.new', params: { title: 'Next steps' } }],
    saved: { mime: project, name: /\.deckcraft$/ } },
  { id: 'filmcraft', namespace: 'film', sample: 'clip.mp4', steps: [
    { command: 'file.newSequence', params: { name: 'Main', width: 640, height: 360 } }, { command: 'graphics.newText', params: { text: 'Title' } },
  ], saved: { mime: project, name: /\.fcproj$/ } },
  { id: 'effectcraft', namespace: 'effect', sample: 'clip.mp4', steps: [{ command: 'file.newCompFromSelection', params: {} }],
    saved: { mime: project, name: /\.ecproj$/ } },
  { id: 'soundcraft', namespace: 'sound', sample: 'tone.wav', steps: [{ command: 'track.new', params: { count: 1, name: 'Voice' } }],
    saved: { mime: project, name: /\.scraftz$/ } },
];
