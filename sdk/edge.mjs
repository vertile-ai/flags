// One instance per product and environment. Reuse it across warm Worker or Lambda invocations.
export function createFlags(endpoint, apiKey) {
  const cache = new Map();
  return async function flag(key, fallback) {
    if (!endpoint || !apiKey) return fallback;
    const previous = cache.get(key);
    if (previous && previous.until > Date.now()) return previous.value;
    let value = previous?.value ?? fallback;
    try {
      const response = await fetch(endpoint + '/ofrep/v1/evaluate/flags/' + encodeURIComponent(key), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: { targetingKey: 'service' } }),
        signal: AbortSignal.timeout(500),
        redirect: 'manual',
      });
      if (response.ok) {
        const result = await response.json();
        if (typeof result.value === 'boolean') value = result.value;
      }
    } catch {
      // Leave the last global decision in place when the relay is unavailable.
    }
    cache.set(key, { value, until: Date.now() + 5000 });
    return value;
  };
}
