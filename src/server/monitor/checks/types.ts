import 'server-only';
export type CheckResult = {
  ok: boolean;
  latencyMs: number | null;
  message: string;
  sslExpiresAt?: number | null;
};
