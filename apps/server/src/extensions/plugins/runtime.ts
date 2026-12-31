import { createFileLockPort } from '@jini-ai/node-adapters/fs';
import { withFileLock } from '@jini-ai/platform/fs';
import { createPluginSourcePolicy, type PluginActivationRepoPort, type PluginSdkBinding } from '@jini-ai/plugins/host';
import { createPluginInvocationBinding, createPluginModuleImporter, createPluginRuntimeCore, type PluginRuntimeSource } from '@jini-ai/plugins/host/node';
import { createWordCountPlugin } from '@jini-ai/plugins/runtime/built-ins/word-count/plugin';
import { readDefinedPlugin } from '@jini-ai/plugins/runtime/plugin-export';
import { Refusal } from '@sanaa/contracts';

export const workspaceId = 'studio-owner';
export const clock = { nowMs: Date.now, nowIso: () => new Date().toISOString() };
const hook = 'content.entry.beforeSave';
const sdk: PluginSdkBinding = {
  hookIds: [hook], beforeSaveHook: hook, hookSemantics: { [hook]: 'shared' }, runtimeSdkVersion: '0.2.0',
  definePlugin: definition => ({ definition }), buildSdk: ({ sdk }) => sdk, readDefinedPlugin,
};
const source: PluginRuntimeSource = {
  source: 'built-in', entryPath: 'word-count', importModule: async () => ({ default: createWordCountPlugin(sdk) }),
  manifest: { id: 'word-count', version: '1.0.0', name: 'Word Count', sdkRange: '^0.2.0', engine: 1,
    tier: 'tier-3', capabilities: ['hooks.attach', 'content.read', 'content.extend'], hooks: [hook],
    fields: [{ path: 'ext.word-count.count', type: 'integer', queryable: false }], integrity: {} },
};

// The compiled-in source is the only executable in this host. Never import an uploaded module in-process.
function unsupported(): never { throw new Refusal('unavailable', 'This host supports bundled plugins only.'); }

export function pluginRuntime(activationRepo: PluginActivationRepoPort) {
  return createPluginRuntimeCore({
    workspaceId, activationRepo, clock, sources: [source], pluginSdkBinding: sdk, createModuleImporter: createPluginModuleImporter,
    pluginSourcePolicy: createPluginSourcePolicy({ hosted: true, localInstallOptIn: false }),
    tier2CallRunner: unsupported, quarantineTelemetry: unsupported,
    hostBinding: {
      identityNamespace: 'jini', coreOwnerName: 'Studio', capabilityVocabulary: source.manifest.capabilities,
      fileLock: createFileLockPort({ withFileLock }), localInstallDisabledMessage: 'Choose a bundled plugin.',
      archiveReader: unsupported, verifyDigest: unsupported,
      tierPolicy: { execution: 'in-process', siteErrors: unsupported, checkInstall: unsupported,
        allowLoad: ({ record }) => record.source === 'built-in' },
      createInvocationCoreDeps: input => createPluginInvocationBinding({ ...input, beforeSaveHook: hook }),
      declarativeContentTypes: { validateManifest: ({ manifest }) => manifest.contentTypes ? unsupported() : { errors: [] },
        parse: ({ value }) => value ? unsupported() : { decls: [], errors: [] }, plan: unsupported, apply: unsupported },
    },
    text: { scaffoldEntry: '', reloadApprovalRequired: () => 'Review the plugin permissions.', restoreFailedReason: 'Cannot restore the plugin.' },
  });
}
