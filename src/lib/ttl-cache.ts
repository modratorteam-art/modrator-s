// Small per-isolate TTL cache for platform-wide settings (never tenant data, never safety switches).
// Each server instance keeps its own copy for at most `ttlMs`; it is never treated as shared state.
export function ttlCache<T>(ttlMs: number, now: () => number = Date.now) {
  let value: T | undefined, at = 0, inflight: Promise<T> | null = null;
  return {
    async get(load: () => Promise<T>): Promise<T> {
      if (value !== undefined && now() - at < ttlMs) return value;
      if (inflight) return inflight;
      inflight = load().then((v) => { value = v; at = now(); return v; }).finally(() => { inflight = null; });
      return inflight;
    },
    invalidate() { value = undefined; at = 0; },
  };
}
