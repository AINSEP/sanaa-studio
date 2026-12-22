/** Resolve with the first value `read` gives that is not undefined, or fail with `message` after `ms`. */
export async function until<T>(read: () => T | undefined, message: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error(message);
    await pause(50);
  }
}

export const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });
