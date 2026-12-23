'use client';
import { dateTime, dateTimeUTC } from '@/lib/format';
import { useHydrated } from './client';

/**
 * A timestamp in the viewer's time zone. The server does not know that zone, so the server
 * render (and the hydration pass) show UTC, labelled; the local time follows right after.
 */
export function LocalTime({ ts, className }: { ts: number; className?: string }) {
  const hydrated = useHydrated();
  return (
    <time dateTime={new Date(ts).toISOString()} className={className}>
      {hydrated ? dateTime(ts) : `${dateTimeUTC(ts)} UTC`}
    </time>
  );
}
