/** A saved copy of `id` stands in for the one read until the read is as new. A copy of anything else never does. */
export function newestCopy<Value extends { id: string; revision: number }>(id: string | undefined, read: Value | undefined, saved: Value | undefined) {
  return saved && saved.id === id && (!read || read.revision < saved.revision) ? saved : read;
}
