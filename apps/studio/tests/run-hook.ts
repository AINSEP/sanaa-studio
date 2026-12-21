import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { setImmediate } from 'node:timers/promises';

/** Mounts a hook with its effects running. It renders no elements, so a bare event target stands in for the DOM. */
export function runHook<Value>(useHook: () => Value) {
  const document = { nodeType: 9, addEventListener: () => undefined, removeEventListener: () => undefined };
  const container = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: document, addEventListener: () => undefined, removeEventListener: () => undefined };
  Object.assign(globalThis, { window: globalThis.window ?? { HTMLIFrameElement: class {} } });
  let value!: Value;
  function Probe() { value = useHook(); return null; }
  const root = createRoot(container as never);
  flushSync(() => root.render(createElement(Probe)));
  return {
    get current() { return value; },
    settle: async () => { for (let i = 0; i < 5; i++) await setImmediate(); },
    unmount: () => root.unmount(),
  };
}
