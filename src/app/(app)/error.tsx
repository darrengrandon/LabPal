'use client';
import { Notice } from '@/components/ui';

export default function ErrorView({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="page">
      <Notice tone="error">
        <strong>This view failed to load.</strong> {error.message || 'Unexpected error.'}
        {error.digest ? <span className="mono xsmall muted"> ref {error.digest}</span> : null}
      </Notice>
      <div>
        <button type="button" className="btn" onClick={reset}>
          Try again
        </button>
      </div>
    </div>
  );
}
