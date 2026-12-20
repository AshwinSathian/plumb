const MAX_ATTEMPTS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// GET with a deadline and capped retries with full jitter. Only for idempotent reads.
export async function getJson(target, { timeoutMs = 5000, headers = {} } = {}) {
  let lastError;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(target, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status >= 500) throw new Error(`upstream ${res.status}`);
      if (!res.ok) throw Object.assign(new Error(`upstream ${res.status}`), { final: true });
      return await res.json();
    } catch (err) {
      lastError = err;
      if (err.final) break;
      await sleep(Math.random() * 200 * 2 ** attempt);
    }
  }
  throw lastError;
}
