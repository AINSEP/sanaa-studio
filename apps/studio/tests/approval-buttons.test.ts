import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { ApprovalCard } from '../src/shared/chat-approval.js';
import { ApprovalRow } from '../src/shared/diagnostics.js';
import { runHook } from './run-hook.js';

type Button = ReactElement<{ disabled?: boolean; onClick(): void; children?: ReactNode }>;

function buttons(node: ReactNode): Button[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  return node.type === 'button' ? [node as Button] : buttons(node.props.children);
}

async function answersOnce(render: (invoke: () => Promise<void>) => ReactNode) {
  let calls = 0;
  let finish!: () => void;
  const invoke = () => { calls++; return new Promise<void>(resolve => { finish = resolve; }); };
  const hook = runHook(() => render(invoke));
  for (const index of [0, 1]) {
    buttons(hook.current)[index]!.props.onClick();
    await hook.settle();
    assert.deepEqual(buttons(hook.current).map(button => button.props.disabled), [true, true]);
    finish();
    await hook.settle();
    assert.deepEqual(buttons(hook.current).map(button => button.props.disabled), [false, false]);
  }
  assert.equal(calls, 2);
  hook.unmount();
}

const entry = { id: '7b0c6f0e-2a55-4a0e-9d5c-1f3a9f4d2b10', tool: 'brand.delete', input: {}, expiresAt: 0 };
const t = (key: string) => key;

test('the chat approval card takes no second answer while one is pending', () =>
  answersOnce(invoke => ApprovalCard({ args: entry, status: 'executing', invoke, useTHook: () => t })));

test('the approval panel takes no second answer while one is pending', () =>
  answersOnce(invoke => ApprovalRow({ entry: entry as never, session: { invoke }, t })));
