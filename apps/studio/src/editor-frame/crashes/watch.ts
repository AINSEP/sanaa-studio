import { createCrashLog, type CrashLog, type CrashSource } from './record.js';

/** The parts of an editor's iframe this needs, so a test can stand in for it. */
export type CrashFrame = Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & { readonly contentWindow: unknown };
type FrameWindow = Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & { console: { error(...args: unknown[]): void } };
type FrameEvent = Event & { error?: unknown; message?: string; filename?: string; lineno?: number; colno?: number; reason?: unknown };

/**
 * Records what goes wrong inside an editor's frame. Every load is a new document, so it listens again on each.
 * The frame's events are left alone: the editor's own crash screen and console output stay as they are.
 */
export function watchEditorCrashes(frame: CrashFrame, source: CrashSource) {
  let detach = () => {};
  function attach() {
    detach();
    detach = listen(frame.contentWindow as FrameWindow | null, createCrashLog(source));
  }
  attach();
  frame.addEventListener('load', attach);
  return () => { frame.removeEventListener('load', attach); detach(); };
}

function listen(child: FrameWindow | null, log: CrashLog) {
  // The browser's own error page is another origin, which refuses every property used here.
  try { return child ? hook(child, log) : () => {}; }
  catch { return () => {}; }
}

function hook(child: FrameWindow, log: CrashLog) {
  const logs = child.console;
  const original = logs.error;
  // A Rust panic's text reaches the page only here.
  const wrapped = (...args: unknown[]) => {
    original.apply(logs, args);
    if (typeof args[0] === 'string') log.note(args[0]);
  };
  const onError = (event: FrameEvent) => {
    const location = event.filename ? `at ${event.filename}:${event.lineno}:${event.colno}` : undefined;
    log.failed(event.error ?? event.message, location);
  };
  const onRejection = (event: FrameEvent) => { log.failed(event.reason); };
  child.addEventListener('error', onError);
  child.addEventListener('unhandledrejection', onRejection);
  logs.error = wrapped;
  return () => {
    log.flush();
    if (logs.error === wrapped) logs.error = original;
    try {
      child.removeEventListener('error', onError);
      child.removeEventListener('unhandledrejection', onRejection);
    } catch { /* The frame now shows another origin, and the old document went with its listeners. */ }
  };
}
