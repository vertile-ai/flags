// Vertile server flags. Keep this file in sync with vertile-flags/sdk/flags.ts.
import { OpenFeature } from '@openfeature/server-sdk';
import { OFREPProvider } from '@openfeature/ofrep-provider';

const endpoint = process.env.OFREP_ENDPOINT;
const apiKey = process.env.VERTILE_FLAGS_KEY;
const client = OpenFeature.getClient('vertile');
if (endpoint && apiKey) {
  OpenFeature.setProvider('vertile', new OFREPProvider({
    baseUrl: endpoint,
    headers: [['Authorization', 'Bearer ' + apiKey]],
    // Local development reaches the hosted service over the public network.
    timeoutMs: process.env.NODE_ENV === 'production' ? 500 : 3000,
  }));
}

// These switches are global within one product and environment. Never cache per-user rules here.
const cache = new Map<string, { value: boolean; until: number }>();
export async function flag(key: string, fallback: boolean): Promise<boolean> {
  if (!endpoint || !apiKey) return fallback;
  const last = cache.get(key);
  if (last && last.until > Date.now()) return last.value;
  const result = await client.getBooleanDetails(key, fallback, { targetingKey: 'service' });
  const value = result.errorCode ? last?.value ?? fallback : result.value;
  cache.set(key, { value, until: Date.now() + 5000 });
  return value;
}
