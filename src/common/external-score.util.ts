import * as dns from 'dns';
import { isIP } from 'net';
import * as https from 'https';
import * as http from 'http';

export const normalizeExternalId = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const insecureTlsEnabled = () =>
  process.env.ANILIST_INSECURE_TLS === 'true' ||
  process.env.EXTERNAL_SCORES_INSECURE_TLS === 'true' ||
  process.env.EXTERNAL_SCORES_JIKAN_INSECURE_TLS === 'true';

type ResolvedHost = { address: string; family: 4 | 6 };

/** Reject RFC1918 / loopback / link-local / ULA so we never pin a filtered DNS sinkhole. */
export const isPrivateExternalIp = (ip: string): boolean => {
  const version = isIP(ip);
  if (!version) return false;

  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (/^fe[89ab]/i.test(normalized)) return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateExternalIp(mapped[1]);
    return false;
  }

  if (ip.startsWith('10.')) return true;
  if (ip.startsWith('127.')) return true;
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('169.254.')) return true;
  const [first, second] = ip.split('.').map(Number);
  return first === 172 && second >= 16 && second <= 31;
};

export const formatExternalHttpError = (status: number): string => {
  if (status === 502 || status === 503 || status === 504) {
    return `HTTP ${status} (vendor timeout)`;
  }
  return `HTTP ${status}`;
};

const parsePublicDnsServers = (): string[] => {
  const raw = (
    process.env.ANILIST_DNS_SERVERS ?? process.env.EXTERNAL_SCORES_DNS_SERVERS
  )?.trim();
  if (raw) {
    const servers = raw
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (servers.length > 0) return servers;
  }
  return ['8.8.8.8', '1.1.1.1'];
};

const publicDnsResolver = new dns.Resolver();
publicDnsResolver.setServers(parsePublicDnsServers());

const resolveFamilyViaPublicDns = (
  hostname: string,
  family: 4 | 6,
): Promise<string> =>
  new Promise((resolve, reject) => {
    const onResolved = (
      error: NodeJS.ErrnoException | null,
      addresses?: string[],
    ) => {
      if (error) {
        reject(error);
        return;
      }

      const publicIp = addresses?.find((ip) => !isPrivateExternalIp(ip));
      if (!publicIp) {
        reject(new Error(`No public IPv${family} for ${hostname}`));
        return;
      }

      resolve(publicIp);
    };

    if (family === 4) {
      publicDnsResolver.resolve4(hostname, onResolved);
    } else {
      publicDnsResolver.resolve6(hostname, onResolved);
    }
  });

const tryResolveFamily = async (
  hostname: string,
  family: 4 | 6,
): Promise<string | null> => {
  try {
    const { address } = await dns.promises.lookup(hostname, { family });
    if (!isPrivateExternalIp(address)) return address;
  } catch {
    // Some hosts rewrite blocked domains to 10.x — try public DNS next.
  }

  try {
    return await resolveFamilyViaPublicDns(hostname, family);
  } catch {
    return null;
  }
};

/**
 * Prefer IPv4 first because some production/corporate resolvers return private
 * A records for blocked domains. Also collect IPv6 so AniList still works when
 * graphql.anilist.co is AAAA-only (or IPv4 is filtered). Node Happy Eyeballs
 * can try both when lookup is called with `all: true`.
 */
const resolveExternalHostAddresses = async (
  hostname: string,
): Promise<ResolvedHost[]> => {
  // Do not wait on public AAAA queries when the system already has usable A records.
  const system: dns.LookupAddress[] = await dns.promises
    .lookup(hostname, { all: true })
    .catch(() => []);
  const usable = system.filter(
    (row): row is ResolvedHost =>
      (row.family === 4 || row.family === 6) &&
      !isPrivateExternalIp(row.address),
  );
  if (usable.length) return usable.sort((a, b) => a.family - b.family);
  const [ipv4, ipv6] = await Promise.all([
    tryResolveFamily(hostname, 4),
    tryResolveFamily(hostname, 6),
  ]);
  const addresses: ResolvedHost[] = [];
  if (ipv4) addresses.push({ address: ipv4, family: 4 });
  if (ipv6) addresses.push({ address: ipv6, family: 6 });
  if (addresses.length === 0) {
    throw new Error(`No public IPv4 or IPv6 for ${hostname}`);
  }
  return addresses;
};

const externalHostLookup: https.AgentOptions['lookup'] = (
  hostname,
  options,
  callback,
) => {
  resolveExternalHostAddresses(hostname)
    .then((addresses) => {
      if (options?.all) {
        callback(null, addresses);
        return;
      }
      const preferred =
        addresses.find((entry) => entry.family === 4) ?? addresses[0];
      callback(null, preferred.address, preferred.family);
    })
    .catch((error) => {
      callback(error as NodeJS.ErrnoException, '', 4);
    });
};

const readErrorCode = (error: unknown): string | null => {
  if (!(error instanceof Error)) return null;
  const withCode = error as Error & { code?: unknown; cause?: unknown };
  if (withCode.code != null && String(withCode.code).trim()) {
    return String(withCode.code).trim();
  }
  const cause = withCode.cause;
  if (cause instanceof Error && cause.message) {
    const nested = readErrorCode(cause);
    if (nested) return nested;
  }
  if (typeof cause === 'object' && cause && 'code' in cause) {
    const code = String((cause as { code?: unknown }).code ?? '').trim();
    if (code) return code;
  }
  return null;
};

const formatRequestError = (error: unknown): string => {
  if (!(error instanceof Error)) return 'Request failed';

  const code = readErrorCode(error);
  const cause = (error as Error & { cause?: unknown }).cause;
  let message = error.message;

  if (cause instanceof Error && cause.message && cause.message !== message) {
    message = `${message} (${cause.message})`;
  }
  if (code && !message.toUpperCase().includes(code.toUpperCase())) {
    message = `${message} [${code}]`;
  }

  return message;
};

/** Human-oriented hint for score-sync / admin logs (Persian). */
export const explainExternalConnectivityFailure = (
  hostname: string,
  technical: string,
): string => {
  const t = technical.toLowerCase();
  const host = hostname || 'external API';

  if (
    t.includes('request timed out') ||
    t.includes('etimedout') ||
    t.includes('timeout')
  ) {
    return `${technical} — اتصال به ${host} تمام شد (تایم‌اوت). احتمالاً از IP سرور به Jikan/AniList دسترسی نیست یا فایروال مسدود است.`;
  }
  if (
    t.includes('enotfound') ||
    t.includes('no public ipv') ||
    t.includes('getaddrinfo')
  ) {
    return `${technical} — نام ${host} resolve نشد یا DNS خصوصی/فیلترشده برگردانده. ANILIST_DNS_SERVERS را روی 8.8.8.8,1.1.1.1 بگذارید.`;
  }
  if (t.includes('econnrefused') || t.includes('connection refused')) {
    return `${technical} — ${host} اتصال را رد کرد (ECONNREFUSED).`;
  }
  if (t.includes('cert') || t.includes('tls') || t.includes('ssl')) {
    return `${technical} — خطای TLS به ${host}. در صورت نیاز EXTERNAL_SCORES_INSECURE_TLS=true (فقط برای تست).`;
  }
  if (t.includes('aborted')) {
    return technical;
  }

  return `${technical} — خطای شبکه/API هنگام تماس با ${host}.`;
};

export const formatExternalRequestError = (
  url: string,
  error?: string,
): string => {
  const fallback = error?.trim() || 'Request failed';
  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    hostname = '';
  }
  const technical = hostname ? `${hostname}: ${fallback}` : fallback;
  return explainExternalConnectivityFailure(hostname, technical);
};

export const isExternalTransportFailure = (
  message: string,
  status = 0,
): boolean => {
  if (status === 0) return true;
  const t = message.toLowerCase();
  return /timed out|etimedout|econnrefused|enotfound|econnreset|socket|no public ipv|getaddrinfo|unreachable|network/i.test(
    t,
  );
};

export const isAbortError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  if (error.name === 'AbortError') return true;
  const msg = error.message.toLowerCase();
  return msg.includes('aborted') || msg.includes('abort');
};

const requestJson = async (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    insecureTls?: boolean;
    signal?: AbortSignal;
  },
): Promise<{ ok: boolean; status: number; json: unknown; error?: string }> => {
  const timeoutMs = init?.timeoutMs ?? 25_000;
  const parsed = new URL(url);
  const isHttps = parsed.protocol === 'https:';
  const transport = isHttps ? https : http;
  const useInsecureTls = init?.insecureTls ?? false;

  if (init?.signal?.aborted) {
    return { ok: false, status: 0, json: null, error: 'Request aborted' };
  }

  return new Promise((resolve) => {
    const req = transport.request(
      url,
      {
        method: init?.method ?? 'GET',
        headers: init?.headers,
        agent: isHttps
          ? new https.Agent({
              rejectUnauthorized: !useInsecureTls,
              lookup: externalHostLookup,
            })
          : undefined,
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          let json: unknown = null;
          if (text.trim()) {
            try {
              json = JSON.parse(text);
            } catch {
              resolve({
                ok: false,
                status: res.statusCode ?? 0,
                json: null,
                error: `Invalid JSON (${res.statusCode ?? 0})`,
              });
              return;
            }
          }

          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            resolve({
              ok: false,
              status,
              json,
              error: formatExternalHttpError(status),
            });
            return;
          }

          resolve({ ok: true, status, json });
        });
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new Error('Request timed out'));
    }, timeoutMs);

    const onAbort = () => {
      clearTimeout(timer);
      req.destroy(new Error('Request aborted'));
    };
    if (init?.signal) {
      init.signal.addEventListener('abort', onAbort, { once: true });
    }

    req.on('error', (error) => {
      clearTimeout(timer);
      if (init?.signal) init.signal.removeEventListener('abort', onAbort);
      resolve({
        ok: false,
        status: 0,
        json: null,
        error: formatExternalRequestError(url, formatRequestError(error)),
      });
    });

    req.on('close', () => {
      clearTimeout(timer);
      if (init?.signal) init.signal.removeEventListener('abort', onAbort);
    });

    if (init?.body) req.write(init.body);
    req.end();
  });
};

const shouldRetryStatus = (status: number) =>
  status === 429 || status === 502 || status === 503 || status === 504;

const requestJsonWithRetry = async (
  url: string,
  init?: Parameters<typeof requestJson>[1],
  attempt = 0,
): Promise<{ ok: boolean; status: number; json: unknown; error?: string }> => {
  if (init?.signal?.aborted) {
    return { ok: false, status: 0, json: null, error: 'Request aborted' };
  }

  const result = await requestJson(url, init);

  if (result.ok) return result;
  if (init?.signal?.aborted || result.error === 'Request aborted')
    return result;
  if (attempt >= 2) return result;
  if (result.status > 0 && !shouldRetryStatus(result.status)) return result;
  if (result.status === 0 && attempt >= 1) return result;

  await sleep(
    result.status === 429 ? 1_000 * (attempt + 1) : 750 * (attempt + 1),
  );
  return requestJsonWithRetry(url, init, attempt + 1);
};

/** GET JSON for external score providers (Jikan, etc.) with public-DNS lookup. */
export const externalHttpGetJson = async (
  url: string,
  init?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<{ ok: boolean; status: number; json: unknown; error?: string }> =>
  requestJsonWithRetry(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    insecureTls: insecureTlsEnabled(),
    timeoutMs: init?.timeoutMs ?? 20_000,
    signal: init?.signal,
  });

/** Shared AniList GraphQL POST (import/search/fill + retries). */
export const anilistGraphqlRequest = async (
  query: string,
  variables: Record<string, unknown>,
  options?: {
    singleAttempt?: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
  },
): Promise<{ ok: boolean; status: number; json: unknown; error?: string }> =>
  (options?.singleAttempt ? requestJson : requestJsonWithRetry)(
    'https://graphql.anilist.co',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      timeoutMs: options?.timeoutMs,
      insecureTls: insecureTlsEnabled(),
    },
  );
