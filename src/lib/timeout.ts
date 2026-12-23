/**
 * Waits at most `ms` for `p`; on timeout or error resolves with `fallback`. Never rejects, and
 * clears its timer, so a hung source (df on a dead NFS mount, smartctl on a sleeping disk)
 * costs a bounded wait and leaves nothing behind. The underlying work is not cancelled.
 */
export function bounded<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([p.catch(() => fallback), late]).finally(() => clearTimeout(timer));
}
