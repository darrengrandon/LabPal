/** URL of a file in the hub; `download` forces an attachment. */
export const rawUrl = (p: string, download = false) => `/api/files/raw?path=${encodeURIComponent(p)}${download ? '&download=1' : ''}`;

/** Parent folder of a relative path ('' is the root). */
export const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
