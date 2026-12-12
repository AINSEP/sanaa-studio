const state = { imported: true, disposes: 0 };
globalThis.__sanaaTraceFixture = state;

const events = [];
const tracker = { end() {}, run(work) { return work(); } };
const observability = {
  metric() {},
  trackRequest() { return tracker; },
  trackDbQuery() { return tracker; },
  trackOutboundCall() { return tracker; },
  trackAgentRun() { return tracker; },
  trackOperation() { return tracker; },
  reportError() { return false; },
  activeTraceIds() { return undefined; },
};

export default {
  definition: {
    setup(sdk) {
      sdk.providers.register({
        contract: 'ai_trace', id: 'sqlite_trace', contractVersion: 1,
        factory: () => ({
          port: { record(event) { events.push(event); }, flush: async () => {} },
          dispose: () => { state.disposes += 1; },
        }),
      });
      sdk.providers.register({
        contract: 'observability', id: 'sqlite_trace', contractVersion: 1,
        factory: () => ({ port: observability, dispose: () => { state.disposes += 1; } }),
      });
    },
  },
};
