import { createAiTraceRecorder, type AiRunOutcome, type AiTraceSink } from '@jini-ai/core/contracts/ai-trace';

type TurnTrace = {
  observe(event: Record<string, unknown>): void;
  finish(outcome: AiRunOutcome, error?: { message: string; code?: string }): void;
};

/** One turn's recorder over the AI trace sink; without a sink both methods are no-ops. */
export function traceTurn(required: {
  sink?: AiTraceSink; runId: string; provider: string; model: string; input: string; secrets: string[]; traceId?: string;
}): TurnTrace {
  const { sink } = required;
  if (!sink) {
    return {
      observe: (_event: Record<string, unknown>) => undefined,
      finish: (_outcome: AiRunOutcome, _error?: { message: string; code?: string }) => undefined,
    };
  }
  const recorder = createAiTraceRecorder({ sink, runId: required.runId, agentId: required.provider }, {
    provider: required.provider, model: required.model, capture: 'full', exactSecrets: required.secrets,
    onSinkError: () => undefined, ...(required.traceId === undefined ? {} : { traceId: required.traceId }),
  });
  recorder.start({ input: required.input });
  let finished = false;
  return {
    observe: (event: Record<string, unknown>) => recorder.observe(event),
    finish: (outcome: AiRunOutcome, error?: { message: string; code?: string }) => {
      if (finished) return;
      finished = true;
      recorder.finish({ outcome }, { error });
    },
  };
}
