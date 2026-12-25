/** URL of a file in the hub; `download` forces an attachment. */
export const rawUrl = (p: string, download = false, rootId = 'default') => {
  const base = `/api/files/raw?path=${encodeURIComponent(p)}${download ? '&download=1' : ''}`;
  return rootId && rootId !== 'default' ? `${base}&root=${encodeURIComponent(rootId)}` : base;
};

/** Parent folder of a relative path ('' is the root). */
export const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** URL for navigating to a storage root and optional relative directory in File Hub. */
export const filesHref = (rootId: string, dir = '') => {
  const sp = new URLSearchParams();
  if (rootId && rootId !== 'default') sp.set('root', rootId);
  if (dir) sp.set('path', dir);
  const qs = sp.toString();
  return qs ? `/files?${qs}` : '/files';
};
