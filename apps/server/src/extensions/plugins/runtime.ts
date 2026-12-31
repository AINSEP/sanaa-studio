import { createFileLockPort } from '@jini-ai/node-adapters/fs';
import { withFileLock } from '@jini-ai/platform/fs';
import { createPluginSourcePolicy, type PluginActivationRepoPort } from '@jini-ai/plugins/host';
import { createPluginModuleImporter, createPluginRuntimeCore, type PluginRuntimeSource } from '@jini-ai/plugins/host/node';
import { binding, sdk } from './plugin-worker.js';
import { runBundled } from './runner.js';
import { Refusal } from '@sanaa/contracts';

export const workspaceId = 'studio-owner';
export const clock = { nowMs: Date.now, nowIso: () => new Date().toISOString() };
const source: PluginRuntimeSource = {
  source: 'built-in', entryPath: 'word-count', importModule: unsupported,
  manifest: { id: 'word-count', version: '1.0.0', name: 'Word Count', sdkRange: '^0.2.0', engine: 1,
    tier: 'tier-2', capabilities: ['hooks.attach', 'content.read', 'content.extend'], hooks: [sdk.beforeSaveHook],
    fields: [{ path: 'ext.word-count.count', type: 'integer', queryable: false }], integrity: {} },
};

// The compiled-in source is the only executable in this host. Never import an uploaded module in-process.
function unsupported(): never { throw new Refusal('unavailable', 'This host supports bundled plugins only.'); }

export function pluginRuntime(activationRepo: PluginActivationRepoPort) {
  return createPluginRuntimeCore({
    workspaceId, activationRepo, clock, sources: [source], pluginSdkBinding: sdk, createModuleImporter: createPluginModuleImporter,
    pluginSourcePolicy: createPluginSourcePolicy({ hosted: true, localInstallOptIn: false }),
    tier2CallRunner: runBundled, quarantineTelemetry: unsupported,
    hostBinding: {
      identityNamespace: 'jini', coreOwnerName: 'Studio', capabilityVocabulary: source.manifest.capabilities,
      fileLock: createFileLockPort({ withFileLock }), localInstallDisabledMessage: 'Choose a bundled plugin.',
      archiveReader: unsupported, verifyDigest: unsupported,
      tierPolicy: { execution: 'worker', siteErrors: unsupported, checkInstall: unsupported,
        allowLoad: ({ record }) => record.source === 'built-in' },
      createInvocationCoreDeps: binding.createInvocationCoreDeps,
      declarativeContentTypes: { validateManifest: ({ manifest }) => manifest.contentTypes ? unsupported() : { errors: [] },
        parse: ({ value }) => value ? unsupported() : { decls: [], errors: [] }, plan: unsupported, apply: unsupported },
    },
    text: { scaffoldEntry: '', reloadApprovalRequired: () => 'Review the plugin permissions.', restoreFailedReason: 'Cannot restore the plugin.' },
  });
}
