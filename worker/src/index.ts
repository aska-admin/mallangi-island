export interface Env {
  ISLAND_SAVES: KVNamespace;
  ALLOWED_ORIGIN?: string;
  ALLOWED_ORIGINS?: string;
}

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://mallangi-island.mallangi-island.workers.dev',
  'http://127.0.0.1:4173',
];

const MAX_BYTES = 64 * 1024;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function getAllowedOrigins(env: Env): Set<string> {
  const raw = env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN;
  if (!raw) {
    return new Set(DEFAULT_ALLOWED_ORIGINS);
  }
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '*');
  return new Set(list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS);
}

function buildCorsHeaders(request: Request, env: Env): {
  headers: Record<string, string>;
  originAllowed: boolean;
  hasOrigin: boolean;
} {
  const reqOrigin = request.headers.get('Origin')?.trim() || null;
  if (!reqOrigin) {
    return {
      headers: { Vary: 'Origin' },
      originAllowed: false,
      hasOrigin: false,
    };
  }
  const allowed = getAllowedOrigins(env);
  if (allowed.has(reqOrigin)) {
    return {
      headers: {
        'Access-Control-Allow-Origin': reqOrigin,
        'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Island-Key, If-Match',
        Vary: 'Origin',
      },
      originAllowed: true,
      hasOrigin: true,
    };
  }
  return {
    headers: { Vary: 'Origin' },
    originAllowed: false,
    hasOrigin: true,
  };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function checkRateLimit(keyHash: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(keyHash);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(keyHash, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= 30) return false;
  bucket.count += 1;
  return true;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { headers: corsHeaders, originAllowed, hasOrigin } = buildCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      if (hasOrigin && !originAllowed) {
        return new Response('Forbidden Origin', { status: 403, headers: corsHeaders });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (url.pathname !== '/save') {
      return new Response('Not Found', { status: 404, headers: corsHeaders });
    }

    const islandKey = request.headers.get('X-Island-Key')?.trim();
    if (!islandKey || islandKey.length < 8) {
      return new Response('Missing X-Island-Key', { status: 400, headers: corsHeaders });
    }

    const keyHash = await sha256Hex(islandKey);
    if (!checkRateLimit(keyHash)) {
      return new Response('Rate Limit Exceeded', { status: 429, headers: corsHeaders });
    }

    const kvKey = `save:${keyHash}`;

    if (request.method === 'GET') {
      const raw = await env.ISLAND_SAVES.get(kvKey);
      if (!raw) return new Response('Not Found', { status: 404, headers: corsHeaders });
      return new Response(raw, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (request.method === 'PUT') {
      const bodyText = await request.text();
      if (new TextEncoder().encode(bodyText).length > MAX_BYTES) {
        return new Response('Payload Too Large', { status: 413, headers: corsHeaders });
      }

      let incoming: { rev?: number };
      try {
        incoming = JSON.parse(bodyText) as { rev?: number };
      } catch {
        return new Response('Invalid JSON', { status: 400, headers: corsHeaders });
      }
      const existingRaw = await env.ISLAND_SAVES.get(kvKey);
      if (existingRaw) {
        const existing = JSON.parse(existingRaw) as { rev?: number };
        const ifMatch = request.headers.get('If-Match');
        if (ifMatch !== null && Number(ifMatch) !== existing.rev) {
          return new Response(existingRaw, {
            status: 409,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }

      const nextRev = (typeof incoming.rev === 'number' ? incoming.rev : 0) + 1;
      const saved = JSON.stringify({ ...incoming, rev: nextRev });
      await env.ISLAND_SAVES.put(kvKey, saved);
      return new Response(saved, {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
  },
};
