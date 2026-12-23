/*
 * Studio keeps one connection per editor and the newest wins, so with two browser tabs open a tool could reach the other
 * tab's editor. A tab claims its own editor, by connecting it again, right before it asks for a tool that uses it.
 */

/** One editor frame in this tab, as far as claiming it goes. */
export type FrameEditor = {
  /** Connect again once the editor has loaded and connected. Rejects when it never will. */
  claim(): Promise<void>;
  /** Connect again now, or nothing when it has not connected yet. */
  claimNow(): Promise<void> | undefined;
};

/** One editor frame's connection to Studio: `report` as its session allows, `claim` when this tab is about to use it. */
export function createReporter(required: { bindToken(): string | undefined; send(bindToken: string): Promise<unknown> }) {
  let reported: string | undefined;
  let connected!: () => void;
  const first = new Promise<void>(resolve => { connected = resolve; });
  const send = async (bindToken: string) => {
    reported = bindToken;
    try { await required.send(bindToken); }
    catch (error) { reported = undefined; throw error; }
    connected();
  };
  let isConnected = false;
  void first.then(() => { isConnected = true; });
  const claimNow = () => isConnected ? send(required.bindToken()!) : undefined;
  return {
    /** Report a new session token, or the current one `again`. A failure is retried by the next report. */
    report(again = false) {
      const bindToken = required.bindToken();
      if (bindToken && (again || bindToken !== reported)) void send(bindToken).catch(() => undefined);
    },
    claim: async () => {
      await first;
      await claimNow();
    },
    claimNow,
  };
}

/** A frame's claim: `usable` settles false when its editor fails to load or its page goes away first. */
export function frameEditor(reporter: ReturnType<typeof createReporter>, usable: Promise<boolean>): FrameEditor {
  return {
    claim: async () => {
      if (!await usable) throw new Error('The editor did not load.');
      await reporter.claim();
    },
    claimNow: reporter.claimNow,
  };
}

/** The editor frames of this tab, by module. `absent` marks one whose editor is not installed. */
export function createEditorClaims(required: { waitMs: number }) {
  const frames = new Map<string, FrameEditor | 'absent'>();
  const waiting = new Set<() => void>();
  /** False when this tab's editor cannot be used, or has not loaded and connected within the wait. */
  const claim = (moduleId: string) => new Promise<boolean>(resolve => {
    const done = (claimed: boolean) => {
      clearTimeout(timer);
      waiting.delete(look);
      resolve(claimed);
    };
    const look = () => {
      const mine = frames.get(moduleId);
      if (!mine) return;
      waiting.delete(look);
      if (mine === 'absent') return done(false);
      mine.claim().then(() => done(true), () => done(false));
    };
    const timer = setTimeout(done, required.waitMs, false);
    waiting.add(look);
    look();
  });
  const put = (moduleId: string, mine: FrameEditor | 'absent') => {
    frames.set(moduleId, mine);
    for (const look of Array.from(waiting)) look();
    return () => { if (frames.get(moduleId) === mine) frames.delete(moduleId); };
  };
  return {
    claim,
    /** Claim every editor this tab has connected, without waiting on one that is still loading or not installed. */
    claimMounted: async () => {
      await Promise.all([...frames.values()].map(mine => mine === 'absent' ? undefined : mine.claimNow()?.catch(() => undefined)));
    },
    mount: put,
    absent: (moduleId: string) => put(moduleId, 'absent'),
  };
}

/** How long a tab waits for its editor to be checked, loaded and connected. PdfCraft alone is over 100 MB. */
export const editorWaitMs = 120_000;
export const editorClaims = createEditorClaims({ waitMs: editorWaitMs });
