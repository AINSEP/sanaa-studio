/* oxlint-disable unicorn/no-empty-file -- The driver port is documentation-only. */
/**
 * @typedef {{turnId: string, messages: {role: string, content: unknown}[], tools: unknown[], results: {name: string, content: unknown}[]}} DriverStep
 * @typedef {{text: string} | {toolCalls: [{name: string, input: Record<string, unknown>}]}} DriverReply  One tool call per step (jini-driver submits one at a time)
 * @typedef {object} Driver
 * @property {() => Promise<DriverStep | null>} nextTurn
 * @property {(turnId: string, reply: DriverReply) => Promise<void>} reply
 * @property {(turnId: string) => Promise<DriverStep>} toolResults  The step that follows, with the submitted call's result
 */
