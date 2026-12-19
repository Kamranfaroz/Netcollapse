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
  status: number;
  durationMs: number;
  sizeBytes: number;
  outcome: RequestOutcome;
  malicious: boolean;
}

export interface ParsedReplay {
  format: 'har' | 'json-log';
  entries: ReplayEntry[];
  durationMs: number;
  totalBytes: number;
  warnings: string[];
  stats: {
    total: number;
    ok: number;
    rateLimited: number;
    errors: number;
    aborted: number;
    malicious: number;
    p95Ms: number;
  };
}

function sanitizeText(value: unknown, fallback: string, maxLen = 120): string {
  if (typeof value !== 'string') return fallback;
  // Strip control characters and clamp length to prevent log injection or UI blowup.
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length === 0) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

function extractPath(rawUrl: unknown): string {
  const s = sanitizeText(rawUrl, '/', 240);
  try {
    const parsed = new URL(s, 'http://local.replay');
    return sanitizeText(parsed.pathname, '/', 120);
  } catch {
    return sanitizeText(s, '/', 120);
  }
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
    status: number;
    durationMs: number;
    sizeBytes: number;
    malicious: boolean;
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

      const rawStatus = typeof res.status === 'number' && Number.isFinite(res.status) ? Math.trunc(res.status) : 0;
      const status = rawStatus < 0 ? 0 : rawStatus;
      const sizeCheck = sanitizeNonNegNumber(res.bodySize, 0);

      rawItems.push({
        tsMs: parseTimestampMs(entry.startedDateTime),
        method: sanitizeText(req.method, 'GET', 12).toUpperCase(),
        path: extractPath(req.url),
        status,
        durationMs: dur,
        sizeBytes: sizeCheck.value,
        malicious: status === 403,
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

      rawItems.push({
        tsMs: ts,
        method: sanitizeText(item.method, 'GET', 12).toUpperCase(),
        path: extractPath(item.path ?? item.url),
        status,
        durationMs: durCheck.value,
        sizeBytes: sizeCheck.value,
        malicious: Boolean(item.malicious) || status === 403,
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

  // Assign deterministic offsets if timestamps are missing; otherwise sort chronologically.
  const hasTimestamps = rawItems.some((r) => r.tsMs !== null);
  let baseTs = 0;
  if (hasTimestamps) {
    const validTs = rawItems.map((r) => r.tsMs).filter((t): t is number => t !== null);
    baseTs = Math.min(...validTs);
  }

  const normalized = rawItems.map((item) => ({
    ...item,
    offsetMs: hasTimestamps ? (item.tsMs !== null ? Math.max(0, item.tsMs - baseTs) : 0) : item.origIdx * 120,
  }));
  normalized.sort((a, b) => (a.offsetMs !== b.offsetMs ? a.offsetMs - b.offsetMs : a.origIdx - b.origIdx));

  let ok = 0;
  let rateLimited = 0;
  let errors = 0;
  let aborted = 0;
  let malicious = 0;
  let totalBytes = 0;
  const durations: number[] = [];

  const entries: ReplayEntry[] = normalized.map((item, idx) => {
    const outcome = statusToOutcome(item.status);
    if (outcome === 'success') ok += 1;
    else if (outcome === '429') rateLimited += 1;
    else if (outcome === 'timeout') aborted += 1;
    else if (outcome === '503') errors += 1;
    if (item.malicious) malicious += 1;
    totalBytes += item.sizeBytes;
    durations.push(item.durationMs);

    return {
      index: idx,
      offsetMs: item.offsetMs,
      method: item.method,
      path: item.path,
      status: item.status,
      durationMs: item.durationMs,
      sizeBytes: item.sizeBytes,
      outcome,
      malicious: item.malicious,
    };
  });

  durations.sort((a, b) => a - b);
  const p95Ms = durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] ?? 0;

  if (truncated) warnings.push(`Truncated to ${MAX_REPLAY_ENTRIES.toLocaleString()} entries for browser safety.`);
  if (skippedInvalid > 0) warnings.push(`Skipped ${skippedInvalid} malformed entr${skippedInvalid === 1 ? 'y' : 'ies'}.`);
  if (clampedTimings > 0) warnings.push(`Sanitized ${clampedTimings} negative timing value${clampedTimings === 1 ? '' : 's'} to 0ms.`);

  const lastOffset = entries[entries.length - 1]?.offsetMs ?? 0;
  return {
    format,
    entries,
    durationMs: Math.max(1000, lastOffset + 500),
    totalBytes,
    warnings,
    stats: {
      total: entries.length,
      ok,
      rateLimited,
      errors,
      aborted,
      malicious,
      p95Ms,
    },
  };
}
