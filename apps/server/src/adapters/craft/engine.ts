import { join } from 'node:path';
import { Refusal, type CraftEngineStatus } from '@sanaa/contracts';
import { createConfinement, type Confinement } from './confined.js';
import { createDiscovery, type DiscoveryDescriptor, type DiscoveryOptions } from './discovery.js';

export type EngineOptions = DiscoveryOptions & { confinement?: Partial<Confinement> };
export type EngineLaunch = { command: string; confinement: Confinement };
export type EngineLauncher = (() => Promise<EngineLaunch>) & { limits?: Confinement['limits'] };

/** Bind engine-specific operations to the same verified program and confinement. */
export function createCraftEngine<T>(options: EngineOptions, descriptor: DiscoveryDescriptor, operations: (launch: EngineLauncher) => T) {
  const install = join(options.root, 'engines', descriptor.release.id, descriptor.release.version);
  const confinement = createConfinement({ ...options, install, label: descriptor.label, sandbox: descriptor.release.sandbox, overrides: options.confinement });
  const discovery = createDiscovery({ options, descriptor, confinement });
  const launch = Object.assign(async (): Promise<EngineLaunch> => {
    const outcome = await discovery.verify();
    if ('message' in outcome) throw new Refusal('unavailable', outcome.message);
    return { command: outcome.command, confinement };
  }, { limits: confinement.limits });
  return {
    ...operations(launch),
    launch,
    presence: discovery.present,
    async status(signal: AbortSignal): Promise<CraftEngineStatus> {
      signal.throwIfAborted();
      const outcome = await discovery.verify();
      signal.throwIfAborted();
      return 'message' in outcome ? { ready: false, message: outcome.message } : outcome.status;
    },
  };
}
