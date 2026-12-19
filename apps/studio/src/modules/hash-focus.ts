/** Keep a module link pending until its row mounts, then leave focus where the user puts it. */
export function createModuleHashFocus(findRow: (id: string) => Pick<HTMLElement, 'focus'> | null) {
  let hash = '';
  let focused = false;
  return (nextHash: string) => {
    if (nextHash !== hash) {
      hash = nextHash;
      focused = false;
    }
    if (!hash || focused) return;
    const row = findRow(hash.slice(1));
    if (!row) return;
    focused = true;
    row.focus();
  };
}
