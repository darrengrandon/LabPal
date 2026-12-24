export const PAIR_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PAIR_CODE_LENGTH = 6;
export const PAIR_CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

/** Normalizes a user-typed pairing code (case-insensitive, ignores spaces/hyphens) or returns null if invalid. */
export function normalizePairCode(input: string): string | null {
  const cleaned = input.trim().replace(/[\s-]+/g, '').toUpperCase();
  return PAIR_CODE_RE.test(cleaned) ? cleaned : null;
}

/** Formats a 6-character pairing code as `ABC-DEF` for readability. */
export function formatPairCode(code: string): string {
  const clean = normalizePairCode(code);
  if (clean) return `${clean.slice(0, 3)}-${clean.slice(3, 6)}`;
  return code;
}
