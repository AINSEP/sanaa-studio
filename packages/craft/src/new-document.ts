import type { DocumentPlan } from './document.js';
import { projectName } from './plan.js';
import type { CraftStep } from './ports.js';

type Request = { id: string; name?: string; stripMetadata?: boolean; steps?: CraftStep[] } & Record<string, unknown>;
type Kind<Input, Format extends string> = { operation: string; format: Format; input: Input };

/** `name` is Studio's file name; every other setting is a parameter of the engine's file.new. */
export function newDocumentPlan<Input, Format extends string>(
  kind: Kind<Input, Format>, { id, stripMetadata, steps = [], ...request }: Request,
): DocumentPlan<Input, Format> {
  return { ...kind, id, assetId: null, sourceIds: [], suffix: 'new', steps, stripMetadata, request };
}

/** The first step of a new document's job, and the Library file it saves to. `fallback` names one the caller did not. */
export function newDocument({ request }: { request: Readonly<Record<string, unknown>> }, extension: string, fallback: string) {
  const { name, ...params } = request;
  const chosen = projectName(name, extension);
  return { step: { command: 'file.new', params }, name: chosen ?? fallback + '.' + extension, named: chosen !== undefined };
}
