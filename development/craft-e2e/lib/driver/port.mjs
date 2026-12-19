/* oxlint-disable unicorn/no-empty-file -- The driver port is documentation-only. */
/**
 * @typedef {{turnId: string, messages: unknown[], tools: unknown[]}} DriverTurn
 * @typedef {{text: string} | {toolCalls: [{name: string, input: Record<string, unknown>}]}} DriverReply  One tool call per step (jini-driver submits one at a time)
 * @typedef {object} Driver
 * @property {() => Promise<DriverTurn | null>} nextTurn
 * @property {(turnId: string, reply: DriverReply) => Promise<void>} reply
 * @property {(turnId: string) => Promise<unknown>} toolResults
 */
