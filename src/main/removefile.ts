/**
 * Removes ONE file with `unlink`, never `rmSync` (spec 111 FR-494): on Node 22 `rmSync(p, { force: true })` falls back to a recursive
 * delete when a folder is swapped in at `p` between the check and the call. A folder or a link to one is never removed here (EISDIR,
 * EPERM, ...: thrown); a path that is not there (ENOENT, by error code only) is fine. The caller decides what a thrown error means.
 */
export function removeFile(fs: { unlinkSync(p: string): void }, p: string): void {
  try {
    fs.unlinkSync(p);
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code !== 'ENOENT') throw e;
  }
}
