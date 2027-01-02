const key = 'sanaa.tab.inUse';
/** Names this tab to the server, so that a reply or a save started here keeps to the editors open here. */
export const studioTabId = crypto.randomUUID();
let studioTab: ReturnType<typeof createStudioTab> | undefined;

export function startStudioTab() {
  studioTab = createStudioTab(window);
}

export const isStudioTabInUse = () => studioTab?.inUse() ?? true;
export const claimStudioTab = () => studioTab?.claim();
export const subscribeStudioTab = (listener: () => void) => studioTab?.subscribe(listener) ?? (() => undefined);

/** The last focused Studio window keeps reporting even while the person works in another app. */
export function createStudioTab(browser: Window) {
  let inUse = false;
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  const report = (owned: boolean) => {
    if (inUse === owned) return;
    inUse = owned;
    notify();
  };
  // A return reports again even when nothing changed here: a restarted server has forgotten the page.
  browser.addEventListener('focus', () => { if (inUse) notify(); });
  const locks = browser.navigator.locks;
  const update = locks ? watchLock(browser, locks, report) : watchStorage(browser, report);
  return {
    inUse: () => inUse,
    /** Clicking straight into an editor frame focuses this window without a focus event here. */
    claim() { if (!inUse && browser.document.hasFocus()) update(); },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

type Claim = { waiting?: AbortController; release?: () => void };

function watchLock(browser: Window, locks: LockManager, report: (owned: boolean) => void) {
  let claim: Claim | undefined;
  const drop = () => {
    const old = claim;
    claim = undefined;
    old?.waiting?.abort();
    old?.release?.();
    report(false);
  };
  const visible = () => browser.document.visibilityState === 'visible';
  let onPage = true;
  const request = (steal: boolean) => {
    if (!onPage || !visible()) return drop();
    if (claim && (!steal || !claim.waiting)) return;
    drop();
    const attempt: Claim = { waiting: steal ? undefined : new AbortController() };
    claim = attempt;
    const options = attempt.waiting ? { signal: attempt.waiting.signal } : { steal: true };
    void locks.request(key, options, async () => {
      if (claim !== attempt) return;
      attempt.waiting = undefined;
      const held = new Promise<void>(resolve => { attempt.release = resolve; });
      report(true);
      await held;
    }).catch((error: unknown) => {
      if (claim !== attempt) return;
      drop();
      // A steal rejects request() even though the previous owner's callback is still running.
      if (error instanceof DOMException && error.name === 'AbortError') request(false);
    });
  };
  const resume = () => request(browser.document.hasFocus());
  browser.addEventListener('focus', () => request(true));
  browser.document.addEventListener('visibilitychange', resume);
  browser.addEventListener('pagehide', () => { onPage = false; drop(); });
  browser.addEventListener('pageshow', () => { onPage = true; resume(); });
  resume();
  return resume;
}

function watchStorage(browser: Window, report: (owned: boolean) => void) {
  const own = crypto.getRandomValues(new Uint32Array(4)).join('-');
  let onPage = true;
  const update = () => {
    if (!onPage || browser.document.visibilityState !== 'visible') return report(false);
    try {
      const storage = browser.localStorage;
      if (browser.document.hasFocus()) storage.setItem(key, own);
      report([null, own].includes(storage.getItem(key)));
    } catch { report(true); }
  };
  browser.addEventListener('focus', update);
  browser.addEventListener('storage', event => { if (event.key === key || event.key === null) update(); });
  browser.document.addEventListener('visibilitychange', update);
  browser.addEventListener('pageshow', () => { onPage = true; update(); });
  browser.addEventListener('pagehide', () => {
    onPage = false;
    report(false);
    try {
      if (browser.localStorage.getItem(key) === own) browser.localStorage.removeItem(key);
    } catch { /* Storage may be disabled. */ }
  });
  update();
  return update;
}
