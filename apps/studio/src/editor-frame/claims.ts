/*
 * Studio keeps one connection per editor and the newest wins, so with two browser tabs open a tool could reach the other
 * tab's editor. A tab claims its own editor, by connecting it again, right before it asks for a tool that uses it.
 */

/** Connect this tab's editor again, once it has connected at all. */
type Claim = () => Promise<void>;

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
  return {
    /** Report a new session token, or the current one `again`. A failure is retried by the next report. */
    report(again = false) {
      const bindToken = required.bindToken();
      if (bindToken && (again || bindToken !== reported)) void send(bindToken).catch(() => undefined);
    },
    claim: async () => {
      await first;
      await send(required.bindToken()!);
    },
  };
}

/** The editor frames mounted in this tab, by module. */
export function createEditorClaims(required: { waitMs: number }) {
  const mounted = new Map<string, Claim>();
  const waiting = new Set<() => void>();
  /** False when this tab has no connected editor for the module in time. */
  const claim = (moduleId: string) => new Promise<boolean>(resolve => {
    const done = (claimed: boolean) => {
      clearTimeout(timer);
      waiting.delete(look);
      resolve(claimed);
    };
    const look = () => {
      const mine = mounted.get(moduleId);
      if (!mine) return;
      waiting.delete(look);
      mine().then(() => done(true), () => done(false));
    };
    const timer = setTimeout(done, required.waitMs, false);
    waiting.add(look);
    look();
  });
  return {
    claim,
    /** Claim every editor this tab has open, without waiting on one that is still to be installed or opened. */
    claimMounted: async () => { await Promise.all([...mounted.keys()].map(claim)); },
    mount(moduleId: string, mine: Claim) {
      mounted.set(moduleId, mine);
      for (const look of [...waiting]) look();
      return () => { if (mounted.get(moduleId) === mine) mounted.delete(moduleId); };
    },
  };
}

/** This tab's editors. The wait matches the server's own wait for an editor to connect. */
export const editorClaims = createEditorClaims({ waitMs: 20_000 });
