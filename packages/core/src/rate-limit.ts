// Per-client limits for public posts: who a request is from, as the proxy
// reports it, and a counter per key. Used for brick forms
// (createContentServer) and sign-in attempts (@mortar-kit/auth).

/**
 * The client's address as the proxy in front of the server reports it:
 * the last `X-Forwarded-For` entry (the one the nearest proxy added;
 * earlier ones come from the client and can be anything), else `X-Real-IP`.
 * Undefined without either. Only meaningful behind a proxy that sets one
 * of them: without one, the client sends whatever it likes.
 */
export function clientAddress(request: Request): string | undefined {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  return forwarded || request.headers.get('x-real-ip')?.trim() || undefined;
}

/**
 * A fixed-window counter per key: returns 0 while the key is under `max`
 * hits in the current window, else the milliseconds until it resets.
 * Expired windows are swept as it goes, so memory stays bounded by the
 * clients seen in one window.
 */
export function createLimiter(max: number, windowMs: number, now: () => number = Date.now): (key: string) => number {
  const windows = new Map<string, { start: number; hits: number }>();
  let swept = now();
  return (key) => {
    const t = now();
    if (t - swept > windowMs) {
      for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);
      swept = t;
    }
    let w = windows.get(key);
    if (!w || t - w.start >= windowMs) windows.set(key, (w = { start: t, hits: 0 }));
    w.hits += 1;
    return w.hits > max ? w.start + windowMs - t : 0;
  };
}
