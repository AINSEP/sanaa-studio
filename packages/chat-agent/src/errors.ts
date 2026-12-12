import { Refusal } from '@sanaa/contracts';

/** A pinned model the CLI cannot launch. The refusal stays user-facing; the trace records its own code. */
export class ModelUnavailable extends Refusal {
  readonly traceCode = 'AGENT_MODEL_UNRESOLVED';
  constructor(message: string) { super('unavailable', message); }
}
