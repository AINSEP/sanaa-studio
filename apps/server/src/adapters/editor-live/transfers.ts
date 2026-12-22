import { randomUUID } from 'node:crypto';

/** File bytes in flight between the server and one editor page, held in memory only for the length of one call. */
export function createTransfers() {
  const held = new Map<string, Buffer | undefined>();
  return {
    open(bytes?: Uint8Array) {
      const id = randomUUID();
      held.set(id, bytes && Buffer.from(bytes));
      return id;
    },
    read: (id: string) => held.get(id),
    /** Only a transfer this server opened can be filled. */
    write(id: string, bytes: Buffer) {
      if (!held.has(id)) return false;
      held.set(id, bytes);
      return true;
    },
    close: (id: string) => { held.delete(id); },
  };
}
export type Transfers = ReturnType<typeof createTransfers>;
