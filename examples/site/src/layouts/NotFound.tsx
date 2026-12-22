// Shown when a route's document doesn't exist (docRoutes answers 404).
export function NotFound() {
  return (
    <main style={{ padding: '3rem 1.5rem', 'text-align': 'center' }}>
      <h1>Not found</h1>
      <p>There is nothing at this address.</p>
    </main>
  );
}
