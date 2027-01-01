/** A chosen ZIP file as the install tool takes it: its bytes and their SHA-256. */
export async function readArchive(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let text = '';
  // In pieces: one call with every byte as an argument overflows the stack.
  for (let start = 0; start < bytes.length; start += 0x8000) text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return { archiveBase64: btoa(text), sha256: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') };
}
