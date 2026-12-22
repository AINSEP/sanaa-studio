import { createElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { setImmediate } from 'node:timers/promises';
import { ReadProvider } from '../src/shared/hooks.js';

/** Mounts a hook with its effects running. It renders no elements, so a bare event target stands in for the DOM. */
export function runHook<Value>(useHook: () => Value, wrap: (probe: ReactNode) => ReactNode = probe => probe) {
  const document = { nodeType: 9, addEventListener: () => undefined, removeEventListener: () => undefined };
  const container = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: document, addEventListener: () => undefined, removeEventListener: () => undefined };
  Object.assign(globalThis, { window: globalThis.window ?? { HTMLIFrameElement: class {} } });
  let value!: Value;
  function Probe() { value = useHook(); return null; }
  const root = createRoot(container as never);
  const render = () => flushSync(() => root.render(wrap(createElement(ReadProvider, null, createElement(Probe)))));
  render();
  return {
    get current() { return value; },
    rerender: render,
    settle: async () => { for (let i = 0; i < 5; i++) await setImmediate(); },
    unmount: () => root.unmount(),
  };
}
