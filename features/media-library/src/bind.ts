import { toolRisks, type Contributor } from '@sanaa/contracts';
import type { LibraryDeps } from './ports.js';
import { createLibrary, type LibraryService } from './service.js';
import { libraryTools } from './tools.js';
export function bindLibrary(deps: LibraryDeps): Contributor & { service: LibraryService } {
  const service = createLibrary(deps);
  const tools = libraryTools(service);
  return { service, tools, derived: toolRisks(tools) };
}
