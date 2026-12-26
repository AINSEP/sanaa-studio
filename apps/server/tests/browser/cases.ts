import type { CraftEditorPage, EditorStep } from '@sanaa/contracts';

/** What the browser suite does in each module's editor page. */
export type EditorCase = {
  id: string; namespace: string;
  /** The generated sample opened from the Library, or none when the editor starts with a document of its own. */
  sample?: string;
  /** For an editor without such a sample: the module's own job that makes a first document in the Library. */
  make?: { tool: string; input: Readonly<Record<string, unknown>> };
  steps?: readonly EditorStep[];
  /** The command changes the document but not its picture. */
  sameLook?: true;
  /** Before its first command there is nothing to render, only the editor's window, which may not be pictured. */
  blankStart?: true;
  /** It opens on a screen with no column of its own, so the chat sits beside it, in light too. */
  opensBeside?: true;
  /** The type and ending the saved document has in the Library. */
  saved?: { mime: string; name: RegExp };
  startupTheme?: { key: string; value: string; keep: RegExp };
};
/** What the module's own manifest says about its editor page. */
export const editorPage = async (id: string) =>
  (await import(`@sanaa/${id}/manifest`) as Record<string, CraftEditorPage>)[id + 'Page']!;

const project = 'application/x-craft-project';

export const editorCases: readonly EditorCase[] = [
  { id: 'photocraft', namespace: 'photo', sample: 'still.png', steps: [{ command: 'image.adjustments.invert', params: {} }], opensBeside: true,
    saved: { mime: 'image/vnd.adobe.photoshop', name: /\.psd$/ } },
  { id: 'pdfcraft', namespace: 'pdf', sample: 'page.pdf', steps: [{ command: 'page.rotate', params: { pages: [1], degrees: 90 } }],
    saved: { mime: 'application/pdf', name: /\.pdf$/ } },
  { id: 'deckcraft', namespace: 'deck', steps: [{ command: 'slide.new', params: { title: 'Next steps' } }],
    saved: { mime: project, name: /\.deckcraft$/ } },
  { id: 'filmcraft', namespace: 'film', sample: 'clip.mp4', steps: [
    { command: 'file.newSequence', params: { name: 'Main', width: 640, height: 360 } }, { command: 'graphics.newText', params: { text: 'Title' } },
  ], saved: { mime: project, name: /\.fcproj$/ } },
  { id: 'effectcraft', namespace: 'effect', sample: 'clip.mp4', steps: [{ command: 'file.newCompFromSelection', params: {} }], blankStart: true,
    saved: { mime: project, name: /\.ecproj$/ } },
  { id: 'soundcraft', namespace: 'sound', sample: 'tone.wav', steps: [{ command: 'track.new', params: { count: 1, name: 'Voice' } }],
    saved: { mime: project, name: /\.scraftz$/ } },
  { id: 'vectorcraft', namespace: 'vector', sample: 'shape.svg',
    steps: [{ command: 'shape.rectangle', params: { x: 10, y: 120, width: 80, height: 50 } }], saved: { mime: 'image/svg+xml', name: /\.svg$/ } },
  { id: 'lightcraft', namespace: 'light', sample: 'still.png',
    steps: [{ command: 'develop.set', params: { control: 'light.exposure', value: 1 } }], saved: { mime: 'image/png', name: /\.png$/ } },
  { id: 'figcraft', namespace: 'fig', sample: 'shape.svg',
    steps: [{ command: 'node.create', params: { type: 'rectangle', x: 40, y: 140, width: 120, height: 60 } }], saved: { mime: project, name: /\.figcraft$/ } },
  { id: 'designcraft', namespace: 'design', sample: 'page.idml',
    startupTheme: { key: 'designcraft.theme', value: '{"themeMigrated":true,"appTheme":{"mode":"dark","motion":"reduced"}}',
      keep: /"motion"\s*:\s*"reduced"/ },
    steps: [{ command: 'frame.create', params: { rect: [6, 6, 40, 30], content: 'text', text: 'Heading' } }],
    saved: { mime: project, name: /\.designcraft$/ } },
  { id: 'materialcraft', namespace: 'material',
    startupTheme: { key: 'materialcraft/config.toml', value: '[prefs]\nui_scale = 1.1\n\n[prefs.appearance]\nmode = "dark"\n',
      keep: /^ui_scale\s*=\s*1\.1$/m },
    make: { tool: 'material.generate', input: { template: 'atomics', size: 32, height: 32 } },
    steps: [{ command: 'graph.comment.add', params: { text: 'Surface detail' } }], sameLook: true, saved: { mime: project, name: /\.mcraft$/ } },
  { id: 'texturecraft', namespace: 'texture',
    startupTheme: { key: 'ui.json', value: '{"mode":"Painting","layout":"Split","hide_ui":false,"windows":{"export":false,"new_project":false,"about":false,"shortcuts":false},"uv_zoom":1,"uv_pan":[0,0],"layer_channel":"BaseColor","shelf_filter":"","new_project":{"resolution":512},"prefs":{"brightness":"mediumDark"}}',
      keep: /"resolution"\s*:\s*512/ },
    make: { tool: 'texture.generate', input: { mesh: 'cube', resolution: 128 } },
    steps: [{ command: 'layer.add.fill', params: { name: 'Red paint', color: '#c0392b' } }], saved: { mime: project, name: /\.tcraft$/ } },
];
