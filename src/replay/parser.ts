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
  format: 'har' | 'json-log' | 'ndjson' | 'access-log' | 'csv';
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
    serverErrors: number;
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
const STATIC_MIME_RE = /(text\/css|javascript|ecmascript|image\/|font\/|video\/|audio\/)/i;
const AUTH_RE = /\/(login|signin|sign-in|signup|auth|oauth|token|session|password|sso)\b/i;
const PAY_RE = /\/(payment|pay|checkout|stripe|paypal|billing)\b/i;
const REALTIME_RE = /\/(ws|wss|socket|chat|message|messages|stream|sse|enroll|register|reg)\b/i;
const UNIV_RE = /\/(enroll|course|courses|student|grade|grades|registrar|campus)\b/i;
const CACHE_HINT_RE = /\/(catalog|product|products|drop|sku|items|search|feed)\b/i;
const CLF_LINE_RE =
  /^\S+\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"([A-Z]+)\s+(\S+)(?:\s+[^"]*)?"\s+(\d{3})\s+(\d+|-)(?:\s+(\d+(?:\.\d+)?))?/i;
const PLAIN_LOG_RE =
  /^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\]?\s+\[?(ERROR|ERR|FATAL|CRITICAL|WARN|WARNING|INFO|DEBUG|TRACE)\]?[:\s-]+(.+)$/i;
const HTTP_METHOD_RE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT|TRACE)$/i;
const ERROR_LEVEL_RE = /^(error|err|fatal|critical|crit|panic|alert|emerg)$/i;
const WARN_LEVEL_RE = /^(warn|warning)$/i;
const ANY_LEVEL_RE = /^(error|err|fatal|critical|crit|panic|alert|emerg|warn|warning|info|debug|trace|log)$/i;

function isNonEmptyStr(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0;
}

function hasValidHttpStatusValue(v: unknown): boolean {
  const n = parseFiniteNumber(v);
  if (n === null || !Number.isInteger(n)) return false;
  return n === 0 || (n >= 100 && n <= 599);
}

/**
 * Value-checks entries so business JSON (e.g. { "status": "active", "code": "SKU-1" })
 * never masquerades as HTTP traffic or app logs.
 */
function hasLogLikeField(item: Record<string, unknown>): boolean {
  if (isRecord(item.request)) return true;
  if (
    isNonEmptyStr(item.url) ||
    isNonEmptyStr(item.path) ||
    isNonEmptyStr(item.uri) ||
    isNonEmptyStr(item.endpoint) ||
    isNonEmptyStr(item.requestUrl)
  ) {
    return true;
  }
  const method = item.method ?? item.verb ?? item.httpMethod;
  if (typeof method === 'string' && HTTP_METHOD_RE.test(method.trim())) return true;
  if (
    hasValidHttpStatusValue(item.status) ||
    hasValidHttpStatusValue(item.statusCode) ||
    hasValidHttpStatusValue(item.code) ||
    hasValidHttpStatusValue(item.httpStatus)
  ) {
    return true;
  }
  const rawLevel = item.level ?? item.severity ?? item.logLevel;
  const hasMsg = isNonEmptyStr(item.message) || isNonEmptyStr(item.msg) || isNonEmptyStr(item.error);
  if (typeof rawLevel === 'string' && ANY_LEVEL_RE.test(rawLevel.trim()) && hasMsg) return true;
  const hasTs =
    item.timestamp !== undefined ||
    item.timestampMs !== undefined ||
    item.ts !== undefined ||
    item.startedDateTime !== undefined;
  return hasTs && hasMsg;
}

const MONTH_INDEX: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

interface RawParsedItem {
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
  isStaticMime: boolean;
  isHtmlDoc: boolean;
  hasDnsTiming: boolean;
  origIdx: number;
}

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

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function sanitizeNonNegNumber(value: unknown, fallback = 0): { value: number; clamped: boolean } {
  const n = parseFiniteNumber(value);
  if (n === null) return { value: fallback, clamped: false };
  if (n < 0) return { value: 0, clamped: true };
  return { value: n, clamped: false };
}

function statusToOutcome(status: number): RequestOutcome {
  if (status === 0) return 'timeout';
  if (status === 429) return '429';
  if (status === 403 || status === 401) return 'blocked';
  if (status >= 500 || status >= 400) return '503';
  return 'success';
}

function parseClfTimestampMs(raw: string): number | null {
  const m = raw.match(/^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})\s+([+-]\d{4})$/);
  if (!m) return null;
  const mon = MONTH_INDEX[m[2]!];
  if (mon === undefined) return null;
  const tz = m[7]!;
  const iso = `${m[3]}-${String(mon + 1).padStart(2, '0')}-${m[1]}T${m[4]}:${m[5]}:${m[6]}${tz.slice(0, 3)}:${tz.slice(3)}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function parseTimestampMs(raw: unknown, allowSmallNumber = true): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (!allowSmallNumber && raw < 1_000_000_000) return null;
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Treat naive "YYYY-MM-DD HH:mm:ss" timestamps as UTC so mixed logs don't shift by local TZ.
    const normalizedIso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)
      ? `${trimmed.replace(' ', 'T')}Z`
      : trimmed;
    const ms = Date.parse(normalizedIso);
    if (Number.isFinite(ms)) return ms;
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && (allowSmallNumber || asNum >= 1_000_000_000)) return asNum;
    return parseClfTimestampMs(trimmed);
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonLogItem(item: Record<string, unknown>, origIdx: number): {
  raw: RawParsedItem;
  clamped: boolean;
} {
  const reqObj = isRecord(item.request) ? item.request : null;
  const resObj = isRecord(item.response) ? item.response : null;

  const rawDur =
    item.durationMs ??
    item.latencyMs ??
    item.duration ??
    item.responseTime ??
    item.elapsed ??
    item.rt ??
    (typeof item.time === 'number' && item.time < 1_000_000_000 ? item.time : undefined);
  const durCheck = sanitizeNonNegNumber(rawDur, 0);

  const rawLevel = sanitizeText(item.level ?? item.severity ?? item.logLevel, '', 16).toLowerCase();
  const isErrorLevel = ERROR_LEVEL_RE.test(rawLevel);
  const isWarnLevel = WARN_LEVEL_RE.test(rawLevel);

  const rawStatusNum = parseFiniteNumber(
    item.status ?? item.statusCode ?? item.code ?? item.httpStatus ?? resObj?.status,
  );
  const status =
    rawStatusNum !== null
      ? Math.max(0, Math.trunc(rawStatusNum))
      : isErrorLevel
        ? 500
        : 200;

  const sizeCheck = sanitizeNonNegNumber(
    item.sizeBytes ?? item.bytes ?? item.bodySize ?? item.size ?? item.contentLength ?? resObj?.bodySize,
    0,
  );

  const ts =
    parseTimestampMs(item.timestampMs) ??
    parseTimestampMs(item.timestamp) ??
    parseTimestampMs(item.ts) ??
    parseTimestampMs(item.startedDateTime) ??
    parseTimestampMs(item.date) ??
    parseTimestampMs(item.time, false);

  const rawUrl = item.path ?? item.url ?? item.uri ?? item.endpoint ?? item.requestUrl ?? reqObj?.url;
  const rawMessage = item.message ?? item.msg ?? item.error ?? item.event ?? item.action;
  const urlMeta =
    rawUrl !== undefined && String(rawUrl).trim().length > 0
      ? parseUrlMeta(rawUrl)
      : {
          path: sanitizeText(rawMessage, '/', 120),
          host: '',
          httpScheme: 'unknown' as const,
        };

  const explicitMethod = item.method ?? item.verb ?? item.httpMethod ?? reqObj?.method;
  const defaultMethod = rawLevel
    ? isErrorLevel
      ? 'ERROR'
      : isWarnLevel
        ? 'WARN'
        : rawLevel.toUpperCase()
    : 'GET';

  const mime =
    typeof item.mimeType === 'string'
      ? item.mimeType
      : typeof (resObj?.content && isRecord(resObj.content) ? resObj.content.mimeType : undefined) === 'string'
        ? String((resObj!.content as Record<string, unknown>).mimeType)
        : '';

  return {
    clamped: durCheck.clamped,
    raw: {
      tsMs: ts,
      method: sanitizeText(explicitMethod, defaultMethod, 12).toUpperCase(),
      path: urlMeta.path,
      host: urlMeta.host,
      httpScheme: urlMeta.httpScheme,
      status,
      durationMs: durCheck.value,
      sizeBytes: sizeCheck.value,
      malicious: Boolean(item.malicious) || status === 403,
      isCacheHit: status === 304 || Boolean(item.cacheHit),
      isStaticMime: STATIC_MIME_RE.test(mime),
      isHtmlDoc: mime.toLowerCase().includes('text/html'),
      hasDnsTiming: false,
      origIdx,
    },
  };
}

function tryParseAccessLogLines(text: string): {
  items: RawParsedItem[];
  skipped: number;
  truncated: boolean;
} | null {
  const lines = text.split(/\r?\n/);
  const items: RawParsedItem[] = [];
  let skipped = 0;
  let truncated = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith('#')) continue;
    const clfMatch = line.match(CLF_LINE_RE);
    const plainMatch = clfMatch ? null : line.match(PLAIN_LOG_RE);
    if (!clfMatch && !plainMatch) {
      skipped += 1;
      continue;
    }
    if (items.length >= MAX_REPLAY_ENTRIES) {
      truncated = true;
      break;
    }

    if (clfMatch) {
      const urlMeta = parseUrlMeta(clfMatch[3]);
      const status = Math.max(0, Number.parseInt(clfMatch[4]!, 10) || 0);
      const sizeBytes = clfMatch[5] === '-' ? 0 : Math.max(0, Number.parseInt(clfMatch[5]!, 10) || 0);
      const durRaw = clfMatch[6] !== undefined ? Number(clfMatch[6]) : 0;
      const durationMs = Number.isFinite(durRaw) && durRaw >= 0 ? durRaw : 0;

      items.push({
        tsMs: parseClfTimestampMs(clfMatch[1]!),
        method: sanitizeText(clfMatch[2], 'GET', 12).toUpperCase(),
        path: urlMeta.path,
        host: urlMeta.host,
        httpScheme: urlMeta.httpScheme,
        status,
        durationMs,
        sizeBytes,
        malicious: status === 403,
        isCacheHit: status === 304,
        isStaticMime: false,
        isHtmlDoc: false,
        hasDnsTiming: false,
        origIdx: items.length,
      });
    } else if (plainMatch) {
      const lvl = plainMatch[2]!.toUpperCase();
      const isErr = ERROR_LEVEL_RE.test(lvl);
      const isWarn = WARN_LEVEL_RE.test(lvl);
      items.push({
        tsMs: parseTimestampMs(plainMatch[1]!),
        method: isErr ? 'ERROR' : isWarn ? 'WARN' : lvl,
        path: sanitizeText(plainMatch[3], '/', 120),
        host: '',
        httpScheme: 'unknown',
        status: isErr ? 500 : 200,
        durationMs: 0,
        sizeBytes: 0,
        malicious: false,
        isCacheHit: false,
        isStaticMime: false,
        isHtmlDoc: false,
        hasDnsTiming: false,
        origIdx: items.length,
      });
    }
  }

  return items.length > 0 ? { items, skipped, truncated } : null;
}

function splitCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function tryParseCsv(text: string): {
  items: RawParsedItem[];
  skipped: number;
  clamped: number;
  truncated: boolean;
} | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;
  const headers = splitCsvRow(lines[0]!).map((h) => h.trim());
  const lower = new Set(headers.map((h) => h.toLowerCase()));
  const knownCount = [
    'timestamp', 'timestampms', 'ts', 'time', 'date',
    'url', 'path', 'uri', 'endpoint', 'message', 'msg',
    'status', 'statuscode', 'code', 'level', 'severity',
    'duration', 'durationms', 'latencyms', 'responsetime', 'method',
  ].filter((k) => lower.has(k)).length;
  if (knownCount < 2) return null;

  const items: RawParsedItem[] = [];
  let skipped = 0;
  let clamped = 0;
  let truncated = false;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvRow(lines[i]!);
    if (cols.length < 2) {
      skipped += 1;
      continue;
    }
    if (items.length >= MAX_REPLAY_ENTRIES) {
      truncated = true;
      break;
    }
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (key) obj[key] = cols[c] ?? '';
    }
    if (!hasLogLikeField(obj)) {
      skipped += 1;
      continue;
    }
    const res = parseJsonLogItem(obj, items.length);
    if (res.clamped) clamped += 1;
    items.push(res.raw);
  }

  return items.length > 0 ? { items, skipped, clamped, truncated } : null;
}

function tryParseNdjson(text: string): {
  items: RawParsedItem[];
  skipped: number;
  clamped: number;
  truncated: boolean;
} | null {
  const lines = text.split(/\r?\n/);
  const items: RawParsedItem[] = [];
  let skipped = 0;
  let clamped = 0;
  let truncated = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!.trim();
    if (!line) continue;
    if (!line.startsWith('{')) return null;
    try {
      const obj: unknown = JSON.parse(line);
      if (!isRecord(obj) || !hasLogLikeField(obj)) {
        skipped += 1;
        continue;
      }
      if (items.length >= MAX_REPLAY_ENTRIES) {
        truncated = true;
        break;
      }
      const res = parseJsonLogItem(obj, items.length);
      if (res.clamped) clamped += 1;
      items.push(res.raw);
    } catch {
      skipped += 1;
    }
  }

  return items.length > 0 ? { items, skipped, clamped, truncated } : null;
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

  if (typeof rawText !== 'string') {
    throw new ReplayParseError('EMPTY_FILE', 'The selected file is empty.');
  }
  const cleanText = rawText.replace(/^\uFEFF/, '');
  if (cleanText.trim().length === 0) {
    throw new ReplayParseError('EMPTY_FILE', 'The selected file is empty.');
  }

  const warnings: string[] = [];
  let clampedTimings = 0;
  let skippedInvalid = 0;
  let truncated = false;
  let pageHost = '';
  const rawItems: RawParsedItem[] = [];
  let format: ParsedReplay['format'] = 'json-log';

  let parsed: unknown;
  let jsonOk = false;
  try {
    parsed = JSON.parse(cleanText);
    jsonOk = true;
  } catch {
    jsonOk = false;
  }

  if (jsonOk) {
    if (isRecord(parsed) && isRecord(parsed.log) && Array.isArray(parsed.log.entries)) {
      format = 'har';
      if (Array.isArray(parsed.log.pages) && isRecord(parsed.log.pages[0])) {
        const pageMeta = parseUrlMeta(parsed.log.pages[0].title);
        if (pageMeta.host) pageHost = pageMeta.host;
      }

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
        const content = isRecord(res.content) ? res.content : {};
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

        const rawStatusNum = parseFiniteNumber(res.status);
        const status = rawStatusNum !== null ? Math.max(0, Math.trunc(rawStatusNum)) : 0;
        const bodyNum = parseFiniteNumber(res.bodySize);
        const contentNum = parseFiniteNumber(content.size);
        const sizeBytes =
          bodyNum !== null && bodyNum > 0
            ? bodyNum
            : contentNum !== null && contentNum > 0
              ? contentNum
              : 0;

        const urlMeta = parseUrlMeta(req.url);
        const mime = typeof content.mimeType === 'string' ? content.mimeType : '';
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
          sizeBytes,
          malicious: status === 403,
          isCacheHit,
          isStaticMime: STATIC_MIME_RE.test(mime),
          isHtmlDoc: mime.toLowerCase().includes('text/html'),
          hasDnsTiming,
          origIdx: i,
        });
      }
    } else {
      // Support plain arrays, log wrapper objects, and single structured/HTTP log objects.
      const list = Array.isArray(parsed)
        ? parsed
        : isRecord(parsed)
          ? Array.isArray(parsed.entries)
            ? parsed.entries
            : Array.isArray(parsed.requests)
              ? parsed.requests
              : Array.isArray(parsed.items)
                ? parsed.items
                : Array.isArray(parsed.data)
                  ? parsed.data
                  : Array.isArray(parsed.logs)
                    ? parsed.logs
                    : Array.isArray(parsed.events)
                      ? parsed.events
                      : Array.isArray(parsed.records)
                        ? parsed.records
                        : Array.isArray(parsed.rows)
                          ? parsed.rows
                          : Array.isArray(parsed.hits)
                            ? parsed.hits
                            : hasLogLikeField(parsed)
                              ? [parsed]
                              : null
          : null;

      if (!list) {
        throw new ReplayParseError(
          'UNSUPPORTED_FORMAT',
          'Expected HAR 1.2, JSON log (array/object/wrapper), NDJSON, CSV, or access/app log.',
        );
      }

      format = 'json-log';
      const limit = Math.min(list.length, MAX_REPLAY_ENTRIES);
      if (list.length > MAX_REPLAY_ENTRIES) truncated = true;

      for (let i = 0; i < limit; i += 1) {
        const item = list[i];
        if (!isRecord(item) || !hasLogLikeField(item)) {
          skippedInvalid += 1;
          continue;
        }
        const res = parseJsonLogItem(item, i);
        if (res.clamped) clampedTimings += 1;
        rawItems.push(res.raw);
      }

      if (list.length > 0 && rawItems.length === 0) {
        throw new ReplayParseError(
          'UNSUPPORTED_FORMAT',
          'No HTTP trace or app-log fields found (expected HAR 1.2 or entries with url/path/status/method/level/message).',
        );
      }
    }
  } else {
    const ndjson = tryParseNdjson(cleanText);
    if (ndjson) {
      format = 'ndjson';
      rawItems.push(...ndjson.items);
      skippedInvalid = ndjson.skipped;
      clampedTimings = ndjson.clamped;
      truncated = ndjson.truncated;
    } else {
      const clf = tryParseAccessLogLines(cleanText);
      if (clf) {
        format = 'access-log';
        rawItems.push(...clf.items);
        skippedInvalid = clf.skipped;
        truncated = clf.truncated;
      } else {
        const csv = tryParseCsv(cleanText);
        if (csv) {
          format = 'csv';
          rawItems.push(...csv.items);
          skippedInvalid = csv.skipped;
          clampedTimings = csv.clamped;
          truncated = csv.truncated;
        } else {
          throw new ReplayParseError(
            'INVALID_JSON',
            'File is not valid HAR 1.2, JSON log, NDJSON, CSV, or access/app log.',
          );
        }
      }
    }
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

  const normalized = rawItems.map((item) => ({
    ...item,
    offsetMs: hasTimestamps
      ? item.tsMs !== null
        ? Math.max(0, item.tsMs - baseTs)
        : 0
      : item.origIdx * 120,
  }));
  normalized.sort((a, b) => (a.offsetMs !== b.offsetMs ? a.offsetMs - b.offsetMs : a.origIdx - b.origIdx));

  // Prefer HAR page title host, then first HTML document host, then most frequent host.
  const hostCounts = new Map<string, number>();
  let firstHtmlHost = '';
  for (const r of normalized) {
    if (r.host) {
      hostCounts.set(r.host, (hostCounts.get(r.host) ?? 0) + 1);
      if (!firstHtmlHost && r.isHtmlDoc) firstHtmlHost = r.host;
    }
  }
  const hostsByFreq = [...hostCounts.entries()].sort((a, b) => b[1] - a[1]);
  const primaryHost =
    (pageHost && (hostCounts.has(pageHost) || hostsByFreq.length === 0) ? pageHost : '') ||
    firstHtmlHost ||
    hostsByFreq[0]?.[0] ||
    '';
  const externalHosts = hostsByFreq
    .map(([host]) => host)
    .filter((host) => host !== primaryHost)
    .slice(0, 6);

  let ok = 0;
  let rateLimited = 0;
  let errors = 0;
  let serverErrors = 0;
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
  let backendAppCount = 0;
  let longGapCount = 0;
  let totalBytes = 0;
  const durations: number[] = [];

  const entries: ReplayEntry[] = normalized.map((item, idx) => {
    const prev = idx > 0 ? normalized[idx - 1] : undefined;
    if (prev && item.offsetMs - prev.offsetMs > 30_000) {
      longGapCount += 1;
    }

    const isStaticAsset = STATIC_RE.test(item.path) || item.isStaticMime;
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
    if (item.status >= 500) serverErrors += 1;
    if (isStaticAsset) staticCount += 1;
    if (isAuthPath) authCount += 1;
    if (isPaymentPath) paymentCount += 1;
    if (isRealtimePath) realtimeCount += 1;
    if (UNIV_RE.test(item.path)) univCount += 1;
    if (CACHE_HINT_RE.test(item.path)) cacheHintCount += 1;
    if (item.httpScheme === 'http') httpCount += 1;
    else if (item.httpScheme === 'https') httpsCount += 1;
    if (item.hasDnsTiming) dnsTimingCount += 1;
    if (!isStaticAsset && !item.isCacheHit) {
      dynamicCount += 1;
      if (!isExternalHost && (!item.isHtmlDoc || isAuthPath || isPaymentPath || isRealtimePath || item.method !== 'GET')) {
        backendAppCount += 1;
      }
    }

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
  const hasTls =
    httpsCount > 0 && httpCount === 0
      ? true
      : httpsCount === 0 && httpCount === 0
        ? authCount > 0
        : httpsCount > httpCount;
  const hasCdn = staticCount > 0 || cacheHits > 0;
  const hasCache = hasCdn || cacheHintCount > 0;
  const hasServer = realtimeCount > 0;
  const hasExternal = externalHosts.length > 0 || paymentCount > 0;
  const hasDns = primaryHost !== '' || dnsTimingCount > 0;
  const hasDb = backendAppCount > 0 || (!hasCdn && !hasExternal && dynamicCount > 0);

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
      serverErrors,
      aborted,
      malicious,
      redirects,
      cacheHits,
      clientErrors,
      p95Ms,
    },
  };
}
