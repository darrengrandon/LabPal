import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="auth" id="main">
      <div className="panel auth-card panel-body stack">
        <h1>Not found</h1>
        <p className="muted small">That page does not exist.</p>
        <div>
          <Link className="btn" href="/">
            Back to rack
          </Link>
        </div>
      </div>
    </main>
  );
}
