import { Refusal } from '@sanaa/contracts';

/** OpenCode could not list a usable SubQ model. The refusal stays user-facing; the trace records its own code. */
export class ModelUnavailable extends Refusal {
  readonly traceCode = 'AGENT_MODEL_UNRESOLVED';
  constructor(message: string) { super('unavailable', message); }
}
