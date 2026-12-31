import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { PluginSdkBinding } from '@jini-ai/plugins/host';
import { createPluginInvocationBinding } from '@jini-ai/plugins/host/node';
import { startTier2Worker, type StartTier2WorkerRequired } from '@jini-ai/plugins/host/worker';
import { createWordCountPlugin } from '@jini-ai/plugins/runtime/built-ins/word-count/plugin';
import { readDefinedPlugin } from '@jini-ai/plugins/runtime/plugin-export';

const hook = 'content.entry.beforeSave';
export const sdk: PluginSdkBinding = {
  hookIds: [hook], beforeSaveHook: hook, hookSemantics: { [hook]: 'shared' }, runtimeSdkVersion: '0.2.0',
  definePlugin: definition => ({ definition }), buildSdk: ({ sdk }) => sdk, readDefinedPlugin,
};
export const binding: StartTier2WorkerRequired['binding'] = {
  pluginSdkBinding: sdk,
  createInvocationCoreDeps: input => createPluginInvocationBinding({ ...input, beforeSaveHook: hook }),
};

// The SDK and the only admitted module are compiled into this entry. No disk import or resolver is needed.
if (!isMainThread && workerData?.studioPlugin) {
  void startTier2Worker({ workerData: workerData.studioPlugin, parentPort, binding, registerSdkResolver: () => undefined,
    realImport: async entry => {
      if (entry !== 'word-count') throw new Error('Unknown bundled plugin.');
      return { default: createWordCountPlugin(sdk) };
    },
  });
}
