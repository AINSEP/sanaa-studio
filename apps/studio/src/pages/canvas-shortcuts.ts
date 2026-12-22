import type { KeyboardEvent } from 'react';
import { canvasShortcuts } from '@sanaa/contracts';
import type { useCanvas } from './canvas-model.js';

export function handleCanvasShortcut(model: ReturnType<typeof useCanvas>, event: KeyboardEvent) {
  if (!model.board) return;
  const binding = shortcutBinding(event);
  if (!binding) return;
  const actions = shortcutActions(model, event.shiftKey ? 10 : 1);
  const run = actions[binding.action];
  if (!run) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat || binding.key.startsWith('Arrow')) void run();
}

function shortcutBinding(event: KeyboardEvent) {
  if (penOwnsEscape(event)) return;
  if (event.defaultPrevented || event.altKey || event.nativeEvent.isComposing || ownsKeys(event.target)) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const mod = event.metaKey || event.ctrlKey;
  return canvasShortcuts.find(binding => binding.key === key && binding.mod === mod && (!mod || binding.shift === event.shiftKey));
}

function penOwnsEscape(event: KeyboardEvent) {
  return event.key === 'Escape' && event.target instanceof Element && event.target.closest('[data-canvas-pen]');
}

/** Keys typed into a field, a menu or dialog, or a module's inspector panel belong to that control and not the canvas. */
export function ownsKeys(target: EventTarget) {
  if (target instanceof Element && (target.closest('[data-slot-panel]') || target.closest('[role="menu"], dialog'))) return true;
  return target instanceof HTMLElement && (!!target.closest('input, textarea, select, [role="textbox"]') || target.isContentEditable);
}

function shortcutActions(model: ReturnType<typeof useCanvas>, pixels: number) {
  const selected = (run: () => Promise<unknown>) => model.interaction.selection.length ? run : undefined;
  return {
    left: selected(() => model.nudge(-pixels, 0)), right: selected(() => model.nudge(pixels, 0)),
    up: selected(() => model.nudge(0, -pixels)), down: selected(() => model.nudge(0, pixels)),
    copy: selected(model.copy), duplicate: selected(model.duplicate), delete: selected(model.remove),
    paste: model.clipboard?.count ? model.paste : undefined, clear: model.clearSelection, selectAll: model.selectAll,
    undo: model.history?.undo.length ? model.undo : undefined, redo: model.history?.redo.length ? model.redo : undefined,
  };
}
