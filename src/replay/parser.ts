import type { RequestOutcome } from '../sim';

export const MAX_REPLAY_BYTES = 10 * 1024 * 1024;
export const MAX_REPLAY_ENTRIES = 50_000;

export class ReplayParseError extends Error {
  public readonly code:
    | 'EMPTY_FILE'
    | 'FILE_TOO_LARGE'
    | 'INVALID_JSON'
    | 'UNSUPPORTED_FORMAT'
    | 'NO_VALID_ENTRIES';

  constructor(
    code:
      | 'EMPTY_FILE'
      | 'FILE_TOO_LARGE'
      | 'INVALID_JSON'
      | 'UNSUPPORTED_FORMAT'
      | 'NO_VALID_ENTRIES',
    message: string,
  ) {
    super(message);
    this.name = 'ReplayParseError';
    this.code = code;
  }
}

export interface ReplayEntry {
  index: number;
  offsetMs: number;
  method: string;
  path: string;
  host: string;
  httpScheme: 'https' | 'http' | 'unknown';
  status: number;
  durationMs: number;
  sizeBytes: number;
  outcome: RequestOutcome;
  malicious: boolean;
  isStaticAsset: boolean;
  isCacheHit: boolean;
  isAuthPath: boolean;
  isPaymentPath: boolean;
  isRealtimePath: boolean;
  isRedirect: boolean;
  isClientError: boolean;
  isExternalHost: boolean;
  hasDnsTiming: boolean;
}

export interface ReplaySiteProfile {
  primaryHost: string;
  externalHosts: string[];
  siteKind: 'ecommerce' | 'messaging' | 'university' | 'static-web' | 'web-api';
  hasDns: boolean;
  hasWaf: boolean;
  hasTls: boolean;
  hasPlainHttp: boolean;
  hasCache: boolean;
  hasCdn: boolean;
  hasServer: boolean;
  hasDb: boolean;
  hasExternal: boolean;
  externalLabel: string;
  serverLabel: string;
  staticCount: number;
  cacheHitCount: number;
  redirectCount: number;
  clientErrors: number;
  authCount: number;
  httpCount: number;
  httpsCount: number;
  longGapCount: number;
}

export interface ParsedReplay {
  format: 'har' | 'json-log';
  entries: ReplayEntry[];
  durationMs: number;
  totalBytes: number;
  warnings: string[];
  siteProfile: ReplaySiteProfile;
  stats: {
    total: number;
    ok: number;
    rateLimited: number;
    errors: number;
    aborted: number;
    malicious: number;
    redirects: number;
    cacheHits: number;
    clientErrors: number;
    p95Ms: number;
  };
}

const STATIC_RE =
  /(\.(js|mjs|css|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|map)$|\/(static|assets|_next|cdn|media|images|fonts)\/)/i;
const AUTH_RE = /\/(login|signin|sign-in|signup|auth|oauth|token|session|password|sso)\b/i;
const PAY_RE = /\/(payment|pay|checkout|stripe|paypal|billing|cart|order)\b/i;
const REALTIME_RE = /\/(ws|wss|socket|chat|message|messages|stream|sse|enroll|register|reg)\b/i;
const UNIV_RE = /\/(enroll|course|courses|student|grade|grades|registrar|campus)\b/i;
const CACHE_HINT_RE = /\/(catalog|product|products|drop|sku|items|search|feed)\b/i;

function sanitizeText(value: unknown, fallback: string, maxLen = 120): string {
  if (typeof value !== 'string') return fallback;
  // Strip control characters and clamp length to prevent log injection or UI blowup.
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length === 0) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

function parseUrlMeta(rawUrl: unknown): {
  path: string;
  host: string;
  httpScheme: 'https' | 'http' | 'unknown';
} {
  const s = sanitizeText(rawUrl, '/', 320);
  const hasAbsoluteScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s);
  try {
    const parsed = new URL(s, 'http://local.replay');
    const path = sanitizeText(parsed.pathname, '/', 120);
    if (!hasAbsoluteScheme) {
      return { path, host: '', httpScheme: 'unknown' };
    }
    const proto = parsed.protocol.toLowerCase();
    const httpScheme =
      proto === 'https:' || proto === 'wss:'
        ? 'https'
        : proto === 'http:' || proto === 'ws:'
          ? 'http'
          : 'unknown';
    return {
      path,
      host: sanitizeText(parsed.hostname.toLowerCase(), '', 64),
      httpScheme,
    };
  } catch {
    return { path: sanitizeText(s, '/', 120), host: '', httpScheme: 'unknown' };
  }
}

function hasHarCacheHitHeader(headers: unknown): boolean {
  if (!Array.isArray(headers)) return false;
  for (const h of headers) {
    if (!isRecord(h)) continue;
    const name = typeof h.name === 'string' ? h.name.toLowerCase() : '';
    const val = typeof h.value === 'string' ? h.value.toUpperCase() : '';
    if ((name === 'x-cache' || name === 'cf-cache-status' || name === 'x-vercel-cache') && val.includes('HIT')) {
      return true;
    }
    if (name === 'age') {
      const age = Number(val);
      if (Number.isFinite(age) && age > 0) return true;
    }
  }
  return false;
}

function sanitizeNonNegNumber(value: unknown, fallback = 0): { value: number; clamped: boolean } {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { value: fallback, clamped: false };
  }
  if (value < 0) return { value: 0, clamped: true };
  return { value, clamped: false };
}

function statusToOutcome(status: number): RequestOutcome {
  if (status === 0) return 'timeout';
  if (status === 429) return '429';
  if (status === 403 || status === 401) return 'blocked';
  if (status >= 500 || status >= 400) return '503';
  return 'success';
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks raw byte length before parsing so multi-hundred-MB payloads never stall the UI.
 */
export function parseReplayText(rawText: string, byteSize?: number): ParsedReplay {
  const size = byteSize ?? rawText.length;
  if (size > MAX_REPLAY_BYTES) {
    throw new ReplayParseError(
      'FILE_TOO_LARGE',
      `File exceeds the ${(MAX_REPLAY_BYTES / (1024 * 1024)).toFixed(0)} MB offline safety limit.`,
    );
  }

  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    throw new ReplayParseError('EMPTY_FILE', 'The selected file is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ReplayParseError('INVALID_JSON', 'File is not valid JSON or HAR 1.2.');
  }

  const warnings: string[] = [];
  let clampedTimings = 0;
  let skippedInvalid = 0;
  let truncated = false;

  const rawItems: Array<{
    tsMs: number | null;
    method: string;
    path: string;
    host: string;
    httpScheme: 'https' | 'http' | 'unknown';
    status: number;
    durationMs: number;
    sizeBytes: number;
    malicious: boolean;
    isCacheHit: boolean;
    hasDnsTiming: boolean;
    origIdx: number;
  }> = [];

  let format: 'har' | 'json-log';

  if (isRecord(parsed) && isRecord(parsed.log) && Array.isArray(parsed.log.entries)) {
    format = 'har';
    const list = parsed.log.entries;
    const limit = Math.min(list.length, MAX_REPLAY_ENTRIES);
    if (list.length > MAX_REPLAY_ENTRIES) truncated = true;

    for (let i = 0; i < limit; i += 1) {
      const entry = list[i];
      if (!isRecord(entry)) {
        skippedInvalid += 1;
        continue;
      }
      const req = isRecord(entry.request) ? entry.request : {};
      const res = isRecord(entry.response) ? entry.response : {};
      const timings = isRecord(entry.timings) ? entry.timings : {};

      const timeCheck = sanitizeNonNegNumber(entry.time, NaN);
      let dur = timeCheck.value;
      if (timeCheck.clamped) clampedTimings += 1;
      if (!Number.isFinite(dur)) {
        const wait = sanitizeNonNegNumber(timings.wait, 0);
        const recv = sanitizeNonNegNumber(timings.receive, 0);
        if (wait.clamped || recv.clamped) clampedTimings += 1;
        dur = wait.value + recv.value;
      }

      const rawStatus =
        typeof res.status === 'number' && Number.isFinite(res.status) ? Math.trunc(res.status) : 0;
      const status = rawStatus < 0 ? 0 : rawStatus;
      const sizeCheck = sanitizeNonNegNumber(res.bodySize, 0);
      const urlMeta = parseUrlMeta(req.url);
      const isCacheHit =
        status === 304 ||
        Boolean(entry._fromCache) ||
        hasHarCacheHitHeader(res.headers);
      const hasDnsTiming =
        typeof timings.dns === 'number' && Number.isFinite(timings.dns) && timings.dns > 0;

      rawItems.push({
        tsMs: parseTimestampMs(entry.startedDateTime),
        method: sanitizeText(req.method, 'GET', 12).toUpperCase(),
        path: urlMeta.path,
        host: urlMeta.host,
        httpScheme: urlMeta.httpScheme,
        status,
        durationMs: dur,
        sizeBytes: sizeCheck.value,
        malicious: status === 403,
        isCacheHit,
        hasDnsTiming,
        origIdx: i,
      });
    }
  } else if (Array.isArray(parsed)) {
    format = 'json-log';
    const limit = Math.min(parsed.length, MAX_REPLAY_ENTRIES);
    if (parsed.length > MAX_REPLAY_ENTRIES) truncated = true;

    for (let i = 0; i < limit; i += 1) {
      const item = parsed[i];
      if (!isRecord(item)) {
        skippedInvalid += 1;
        continue;
      }
      const rawDur =
        item.durationMs !== undefined
          ? item.durationMs
          : item.latencyMs !== undefined
            ? item.latencyMs
            : item.duration;
      const durCheck = sanitizeNonNegNumber(rawDur, 0);
      if (durCheck.clamped) clampedTimings += 1;

      const rawStatus =
        typeof item.status === 'number' && Number.isFinite(item.status)
          ? Math.trunc(item.status)
          : 200;
      const status = rawStatus < 0 ? 0 : rawStatus;
      const sizeCheck = sanitizeNonNegNumber(item.sizeBytes ?? item.bytes, 0);

      const ts =
        parseTimestampMs(item.timestampMs) ??
        parseTimestampMs(item.timestamp) ??
        parseTimestampMs(item.time);

      const urlMeta = parseUrlMeta(item.path ?? item.url);

      rawItems.push({
        tsMs: ts,
        method: sanitizeText(item.method, 'GET', 12).toUpperCase(),
        path: urlMeta.path,
        host: urlMeta.host,
        httpScheme: urlMeta.httpScheme,
        status,
        durationMs: durCheck.value,
        sizeBytes: sizeCheck.value,
        malicious: Boolean(item.malicious) || status === 403,
        isCacheHit: status === 304 || Boolean(item.cacheHit),
        hasDnsTiming: false,
        origIdx: i,
      });
    }
  } else {
    throw new ReplayParseError(
      'UNSUPPORTED_FORMAT',
      'Expected a HAR 1.2 file ({ "log": { "entries": [...] } }) or a JSON access-log array.',
    );
  }

  if (rawItems.length === 0) {
    throw new ReplayParseError('NO_VALID_ENTRIES', 'No valid request entries found in file.');
  }

  // Loop (not Math.min(...arr)) so 50,000-entry traces never blow the JS call stack.
  let baseTs = Infinity;
  let hasTimestamps = false;
  for (const r of rawItems) {
    if (r.tsMs !== null) {
      hasTimestamps = true;
      if (r.tsMs < baseTs) baseTs = r.tsMs;
    }
  }
  if (!Number.isFinite(baseTs)) baseTs = 0;

  const hostCounts = new Map<string, number>();
  for (const r of rawItems) {
    if (r.host) hostCounts.set(r.host, (hostCounts.get(r.host) ?? 0) + 1);
  }
  const hostsByFreq = [...hostCounts.entries()].sort((a, b) => b[1] - a[1]);
  const primaryHost = hostsByFreq[0]?.[0] ?? '';
  const externalHosts = hostsByFreq
    .slice(1, 7)
    .map(([host]) => host);

  const normalized = rawItems.map((item) => ({
    ...item,
    offsetMs: hasTimestamps
      ? item.tsMs !== null
        ? Math.max(0, item.tsMs - baseTs)
        : 0
      : item.origIdx * 120,
  }));
  normalized.sort((a, b) => (a.offsetMs !== b.offsetMs ? a.offsetMs - b.offsetMs : a.origIdx - b.origIdx));

  let ok = 0;
  let rateLimited = 0;
  let errors = 0;
  let aborted = 0;
  let malicious = 0;
  let redirects = 0;
  let cacheHits = 0;
  let clientErrors = 0;
  let staticCount = 0;
  let authCount = 0;
  let paymentCount = 0;
  let realtimeCount = 0;
  let univCount = 0;
  let cacheHintCount = 0;
  let httpCount = 0;
  let httpsCount = 0;
  let dnsTimingCount = 0;
  let dynamicCount = 0;
  let longGapCount = 0;
  let totalBytes = 0;
  const durations: number[] = [];

  const entries: ReplayEntry[] = normalized.map((item, idx) => {
    const prev = idx > 0 ? normalized[idx - 1] : undefined;
    if (prev && item.offsetMs - prev.offsetMs > 30_000) {
      longGapCount += 1;
    }

    const isStaticAsset = STATIC_RE.test(item.path);
    const isAuthPath = AUTH_RE.test(item.path);
    const isPaymentPath = PAY_RE.test(item.path);
    const isRealtimePath = REALTIME_RE.test(item.path);
    const isRedirect = item.status >= 300 && item.status < 400 && item.status !== 304;
    const isClientError =
      item.status >= 400 &&
      item.status < 500 &&
      item.status !== 401 &&
      item.status !== 403 &&
      item.status !== 429;
    const isExternalHost = primaryHost !== '' && item.host !== '' && item.host !== primaryHost;
    const outcome = statusToOutcome(item.status);

    if (outcome === 'success') ok += 1;
    else if (outcome === '429') rateLimited += 1;
    else if (outcome === 'timeout') aborted += 1;
    else if (outcome === '503') errors += 1;

    if (item.malicious) malicious += 1;
    if (isRedirect) redirects += 1;
    if (item.isCacheHit) cacheHits += 1;
    if (isClientError) clientErrors += 1;
    if (isStaticAsset) staticCount += 1;
    if (isAuthPath) authCount += 1;
    if (isPaymentPath) paymentCount += 1;
    if (isRealtimePath) realtimeCount += 1;
    if (UNIV_RE.test(item.path)) univCount += 1;
    if (CACHE_HINT_RE.test(item.path)) cacheHintCount += 1;
    if (item.httpScheme === 'http') httpCount += 1;
    else if (item.httpScheme === 'https') httpsCount += 1;
    if (item.hasDnsTiming) dnsTimingCount += 1;
    if (!isStaticAsset && !item.isCacheHit) dynamicCount += 1;

    totalBytes += item.sizeBytes;
    durations.push(item.durationMs);

    return {
      index: idx,
      offsetMs: item.offsetMs,
      method: item.method,
      path: item.path,
      host: item.host,
      httpScheme: item.httpScheme,
      status: item.status,
      durationMs: item.durationMs,
      sizeBytes: item.sizeBytes,
      outcome,
      malicious: item.malicious,
      isStaticAsset,
      isCacheHit: item.isCacheHit,
      isAuthPath,
      isPaymentPath,
      isRealtimePath,
      isRedirect,
      isClientError,
      isExternalHost,
      hasDnsTiming: item.hasDnsTiming,
    };
  });

  durations.sort((a, b) => a - b);
  const p95Ms = durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] ?? 0;

  const hasWaf = malicious > 0 || entries.some((e) => e.status === 403 || e.status === 401);
  const hasPlainHttp = httpCount > 0;
  // Relative JSON logs without explicit http:// don't prove TLS is missing; only explicit https or auth-only relative paths set hasTls.
  const hasTls = httpsCount > 0 && httpCount === 0 ? true : httpsCount === 0 && httpCount === 0 ? authCount > 0 : httpsCount > httpCount;
  const hasCdn = staticCount > 0 || cacheHits > 0;
  const hasCache = hasCdn || cacheHintCount > 0;
  const hasServer = realtimeCount > 0;
  const hasExternal = externalHosts.length > 0 || paymentCount > 0;
  const hasDns = primaryHost !== '' || dnsTimingCount > 0;
  const hasDb = dynamicCount > 0 || (!hasCdn && !hasExternal);

  const siteKind: ReplaySiteProfile['siteKind'] =
    univCount > 0
      ? 'university'
      : realtimeCount > 0
        ? 'messaging'
        : paymentCount > 0
          ? 'ecommerce'
          : staticCount >= Math.ceil(entries.length * 0.6)
            ? 'static-web'
            : 'web-api';

  const externalLabel =
    paymentCount > 0
      ? 'Payment'
      : externalHosts.length === 1
        ? externalHosts[0]!.slice(0, 14)
        : externalHosts.length > 1
          ? `3rd Party (${externalHosts.length})`
          : '3rd Party';

  const serverLabel =
    univCount > 0 ? 'Reg Server' : realtimeCount > 0 ? 'Msg Broker' : 'App Server';

  const siteProfile: ReplaySiteProfile = {
    primaryHost: primaryHost || 'access-log',
    externalHosts,
    siteKind,
    hasDns,
    hasWaf,
    hasTls,
    hasPlainHttp,
    hasCache,
    hasCdn,
    hasServer,
    hasDb,
    hasExternal,
    externalLabel,
    serverLabel,
    staticCount,
    cacheHitCount: cacheHits,
    redirectCount: redirects,
    clientErrors,
    authCount,
    httpCount,
    httpsCount,
    longGapCount,
  };

  if (truncated) warnings.push(`Truncated to ${MAX_REPLAY_ENTRIES.toLocaleString()} entries for browser safety.`);
  if (skippedInvalid > 0) warnings.push(`Skipped ${skippedInvalid} malformed entr${skippedInvalid === 1 ? 'y' : 'ies'}.`);
  if (clampedTimings > 0) warnings.push(`Sanitized ${clampedTimings} negative timing value${clampedTimings === 1 ? '' : 's'} to 0ms.`);
  if (longGapCount > 0) {
    warnings.push(`Found ${longGapCount} idle gap${longGapCount === 1 ? '' : 's'} (>30s) — drag the scrubber or use 4×/8×.`);
  }
  if (hasPlainHttp) {
    warnings.push(`Detected ${httpCount} unencrypted http:// request${httpCount === 1 ? '' : 's'} — passwords exposed without TLS.`);
  }

  const lastOffset = entries[entries.length - 1]?.offsetMs ?? 0;
  return {
    format,
    entries,
    durationMs: Math.max(1000, lastOffset + 500),
    totalBytes,
    warnings,
    siteProfile,
    stats: {
      total: entries.length,
      ok,
      rateLimited,
      errors,
      aborted,
      malicious,
      redirects,
      cacheHits,
      clientErrors,
      p95Ms,
    },
  };
}
