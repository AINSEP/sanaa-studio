import { createAiTraceRecorder, type AiRunOutcome, type AiTraceSink } from '@jini-ai/core/contracts/ai-trace';

type TurnTrace = {
  start(model: string): void;
  observe(event: Record<string, unknown>): void;
  finish(outcome: AiRunOutcome, error?: { message: string; code?: string }): void;
};
type TurnFacts = { sink: AiTraceSink; runId: string; provider: string; input: string; secrets: string[]; traceId?: string };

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
      finish: (_outcome: AiRunOutcome, _error?: { message: string; code?: string }) => undefined,
    };
  }
  let recorder: ReturnType<typeof openRecorder> | undefined;
  let finished = false;
  const start = (model: string) => { recorder ??= openRecorder({ ...required, sink }, model); };
  return {
    start,
    observe: (event: Record<string, unknown>) => recorder?.observe(event),
    finish: (outcome: AiRunOutcome, error?: { message: string; code?: string }) => {
      if (finished) return;
      finished = true;
      start('unresolved');
      recorder?.finish({ outcome }, { error });
    },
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
