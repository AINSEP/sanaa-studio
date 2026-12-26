import type { DesktopLeaveBridge } from '@sanaa/contracts';
import { frameView, guardsLeaving } from '@sanaa/contracts/browser';

type Editor = {
  label: string;
  names(): readonly string[];
  guardsLeaving(): boolean;
  save(): Promise<boolean>;
};

export function openWork() {
  const editors = new Set<Editor>();
  const dirty = ({ names, guardsLeaving }: Editor) => names().length > 0 || guardsLeaving();
  return {
    watch(editor: Editor) {
      editors.add(editor);
      return () => { editors.delete(editor); };
    },
    inspect() {
      return [...editors].filter(dirty).flatMap(editor => {
        const names = editor.names();
        return names.length ? names.map(name => name ? editor.label + ' — ' + name : editor.label) : [editor.label];
      });
    },
    async save() {
      for (const editor of editors) {
        if (dirty(editor) && !await editor.save().catch(() => false)) return false;
      }
      // An editor can have named edits in several documents, while its Save reaches only the one in front.
      return [...editors].every(editor => editor.names().length === 0);
    },
  };
}

export const desktopWork = openWork();

export function frameGuardsLeaving(frame: HTMLIFrameElement) {
  // A failed or navigated frame can be on the browser's error page.
  try { return guardsLeaving(frameView(frame)); }
  catch { return false; }
}

export function startDesktopLeave(page: Window & { sanaa?: DesktopLeaveBridge }) {
  page.sanaa?.onLeaveRequest(async request => request === 'inspect' ? desktopWork.inspect() : desktopWork.save());
}
