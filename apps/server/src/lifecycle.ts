/** Run every cleanup in order, even when an earlier resource fails to close. */
export async function closeInOrder(closers: readonly (() => void | Promise<void>)[]) {
  const failures: unknown[] = [];
  for (const close of closers) {
    try { await close(); }
    catch (error) { failures.push(error); }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'Studio cleanup failed.');
}
