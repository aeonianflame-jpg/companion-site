// Polite fetching: one request at a time, a pause between calls, timeouts and retries with backoff.

const UA = 'companion-site daily data build (public, non commercial; github.com/aeonianflame-jpg/companion-site)';
let last = 0;

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** GET with timeout, retries on network errors, 429 and 5xx. Honours Retry-After. */
export async function get(url, { type = 'json', tries = 4, timeoutMs = 60_000, gapMs = 1300, accept } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    const wait = last + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: accept ?? (type === 'json' ? 'application/json' : 'text/html,*/*') } });
      if (r.ok) return type === 'json' ? await r.json() : await r.text();
      err = new Error(`HTTP ${r.status} for ${url}`);
      if (r.status !== 429 && r.status < 500) throw Object.assign(err, { fatal: true });
      const ra = Number(r.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : 2000 * 2 ** i);
    } catch (e) {
      if (e.fatal) throw e;
      err = e;
      await sleep(2000 * 2 ** i);
    } finally {
      clearTimeout(timer);
    }
  }
  throw err;
}
