import { decodeToolInputObject } from '@jini-ai/core';
import { exportSafeName } from '@jini-ai/core/redaction';
import { z } from 'zod';
import { isDelegatedWrapperToolName, turnUsage } from '@jini-ai/chat/core';
import { toolId, type WorkerTurn } from '@sanaa/contracts';
import { createAiTraceRecorder, type AiRunOutcome, type AiTraceSink } from '@jini-ai/core/contracts/ai-trace';

type TurnError = { message: string; code?: string; requestId?: string };
type TurnTrace = {
  start(model: string): void;
  observe(event: Record<string, unknown>): void;
  finish(outcome: AiRunOutcome, error?: TurnError): void;
};
type TurnFacts = { priorUsage?: WorkerTurn['priorUsage']; sink: AiTraceSink; runId: string; provider: string; input: string; secrets: string[]; traceId?: string };

/**
 * One turn's recorder over the AI trace sink; without a sink every method is a no-op. The run row opens at
 * start(model) with the launch selection or provider id. Jini records observed models on each turn.
 * A turn that fails before launch opens the run as 'unresolved'.
 */
export function traceTurn(required: Omit<TurnFacts, 'sink'> & { sink?: AiTraceSink }): TurnTrace {
  const { sink } = required;
  if (!sink) {
    return {
      start: (_model: string) => undefined,
      observe: (_event: Record<string, unknown>) => undefined,
      finish: (_outcome: AiRunOutcome, _error?: TurnError) => undefined,
    };
  }
  let recorder: ReturnType<typeof openRecorder> | undefined;
  const charge = sessionCharge(required.priorUsage);
  let finished = false;
  const start = (model: string) => { recorder ??= openRecorder({ ...required, sink }, model); };
  return {
    start,
    observe: (event: Record<string, unknown>) => recorder?.observe(charge(studioCall(event, required.secrets))),
    finish: (outcome: AiRunOutcome, error?: TurnError) => {
      if (finished) return;
      finished = true;
      start('unresolved');
      // Jini links a terminal stream error to the host incident by requestId.
      if (outcome === 'failed' && error?.requestId) {
        recorder?.observe({ type: 'error', ...error });
        recorder?.finish({ outcome });
      } else recorder?.finish({ outcome }, { error });
    },
  };
}

/** The recorder takes a per-run charge. Jini reconciles CLI session snapshots against earlier receipts. */
function sessionCharge(prior: WorkerTurn['priorUsage']) {
  const sessions = new Map<string, { sessionId: string; chargedUsd: number }>();
  turnUsage({ events: prior }, { sessions });
  return (event: Record<string, unknown>) => {
    if (event.type !== 'usage' || typeof event.costSessionId !== 'string') return event;
    const usage = turnUsage({ events: [{ kind: 'usage', costSessionId: event.costSessionId,
      costUsd: typeof event.costUsd === 'number' ? event.costUsd : undefined,
      cumulativeCostUsd: typeof event.cumulativeCostUsd === 'number' ? event.cumulativeCostUsd : undefined }] }, { sessions });
    return { ...event, costUsd: usage?.costUsd };
  };
}

function openRecorder(facts: TurnFacts, model: string) {
  const recorder = createAiTraceRecorder({ sink: facts.sink, runId: facts.runId, agentId: facts.provider }, {
    provider: facts.provider, model, capture: 'full', exactSecrets: facts.secrets,
    onSinkError: () => undefined, ...(facts.traceId === undefined ? {} : { traceId: facts.traceId }),
  });
  recorder.start({ input: facts.input });
  return recorder;
}

const delegated = z.object({ toolId });

/** The CLI reports Studio MCP calls through the gateway. Only change the trace label. */
function studioCall(event: Record<string, unknown>, exactSecrets: string[]) {
  if (event.type !== 'tool_use' || typeof event.name !== 'string' || !isDelegatedWrapperToolName({ name: event.name })) return event;
  try {
    const call = delegated.safeParse(decodeToolInputObject({ input: event.input }));
    const name = exportSafeName(call.data?.toolId, { exactSecrets });
    return name ? { ...event, name } : event;
  } catch {
    // An incomplete CLI argument string still has a traceable gateway call.
    return event;
  }
}
