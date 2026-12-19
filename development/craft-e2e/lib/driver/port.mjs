/* oxlint-disable unicorn/no-empty-file -- The driver port is documentation-only. */
/**
 * @typedef {{turnId: string, messages: unknown[], tools: unknown[]}} DriverTurn
 * @typedef {{text: string} | {toolCalls: Array<{name: string, input: Record<string, unknown>}>}} DriverReply
 * @typedef {object} Driver
 * @property {() => Promise<DriverTurn | null>} nextTurn
 * @property {(turnId: string, reply: DriverReply) => Promise<void>} reply
 * @property {(turnId: string) => Promise<unknown>} toolResults
 */
