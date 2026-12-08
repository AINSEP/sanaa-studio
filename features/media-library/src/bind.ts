import type { Contributor } from '@sanaa/contracts';
import type { LibraryDeps } from './ports.js';
import { libraryRisk } from './risk.js';
import { createLibrary, type LibraryService } from './service.js';
import { libraryTools } from './tools.js';
export function bindLibrary(deps: LibraryDeps): Contributor & { service: LibraryService } {
  const service = createLibrary(deps);
  return { service, tools: libraryTools(service), derived: libraryRisk };
}
