export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_PHASE === 'phase-production-build' || process.env.LABPAL_NO_BACKGROUND === 'true') return;
  const { startBackground } = await import('./server/runtime');
  await startBackground();
}
