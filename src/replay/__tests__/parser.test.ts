import { describe, expect, it } from 'vitest';
import {
  MAX_REPLAY_BYTES,
  MAX_REPLAY_ENTRIES,
  parseReplayText,
  ReplayParseError,
} from '../index';

describe('Offline HAR & JSON Access-Log Parser', () => {
  it('parses valid HAR 1.2 traces and sanitizes negative timings and status 0', () => {
    const har = JSON.stringify({
      log: {
        version: '1.2',
        entries: [
          {
            startedDateTime: '2026-12-19T18:00:02.000Z',
            time: 120,
            request: { method: 'post', url: 'https://example.com/api/pay?token=secret' },
            response: { status: 503, bodySize: 200 },
            timings: { wait: 100, receive: 20 },
          },
          {
            startedDateTime: '2026-12-19T18:00:01.000Z',
            time: -1,
            request: { method: 'GET', url: 'https://example.com/home' },
            response: { status: 0, bodySize: -5 },
            timings: { wait: -2, receive: -1 },
          },
          {
            startedDateTime: '2026-12-19T18:00:01.500Z',
            time: 40,
            request: { method: 'GET', url: 'https://example.com/login' },
            response: { status: 403, bodySize: 80 },
            timings: { wait: 35, receive: 5 },
          },
        ],
      },
    });

    const parsed = parseReplayText(har);
    expect(parsed.format).toBe('har');
    expect(parsed.entries.length).toBe(3);
    // Sorted chronologically (1.0s first)
    expect(parsed.entries[0]!.path).toBe('/home');
    expect(parsed.entries[0]!.outcome).toBe('timeout');
    expect(parsed.entries[0]!.durationMs).toBe(0);
    expect(parsed.entries[0]!.sizeBytes).toBe(0);
    // Query strings stripped from path for safety
    expect(parsed.entries[2]!.path).toBe('/api/pay');
    expect(parsed.entries[2]!.method).toBe('POST');
    expect(parsed.entries[2]!.outcome).toBe('503');
    // 403 tagged malicious
    expect(parsed.entries[1]!.malicious).toBe(true);
    expect(parsed.warnings.some((w) => w.includes('negative timing'))).toBe(true);
  });

  it('parses JSON access logs and skips malformed items cleanly', () => {
    const log = JSON.stringify([
      { timestampMs: 500, method: 'GET', path: '/items', status: 200, durationMs: 35 },
      'not-an-object',
      { timestampMs: 100, method: 'POST', path: '/orders', status: 429, durationMs: 12 },
      null,
      { timestampMs: 900, method: 'GET', path: '/api/a\u0000b\nc', status: 200, durationMs: 90 },
    ]);

    const parsed = parseReplayText(log);
    expect(parsed.format).toBe('json-log');
    expect(parsed.entries.length).toBe(3);
    expect(parsed.entries[0]!.status).toBe(429);
    expect(parsed.entries[0]!.outcome).toBe('429');
    expect(parsed.entries[2]!.path).toBe('/api/abc');
    expect(parsed.warnings.some((w) => w.includes('Skipped 2 malformed'))).toBe(true);
  });

  it('rejects empty, invalid JSON, unsupported format, and oversized files with typed errors', () => {
    expect(() => parseReplayText('')).toThrowError(ReplayParseError);
    expect(() => parseReplayText('   \n\t ')).toThrowError(ReplayParseError);
    expect(() => parseReplayText('{broken json')).toThrowError(ReplayParseError);
    expect(() => parseReplayText('{"hello": "world"}')).toThrowError(ReplayParseError);
    expect(() => parseReplayText('[]')).toThrowError(ReplayParseError);
    expect(() => parseReplayText('{"log":{"entries":[]}}')).toThrowError(ReplayParseError);
    expect(() => parseReplayText('[]', MAX_REPLAY_BYTES + 1)).toThrowError(ReplayParseError);
  });

  it('truncates huge entry arrays safely at MAX_REPLAY_ENTRIES', () => {
    const arr = Array.from({ length: MAX_REPLAY_ENTRIES + 25 }, (_, i) => ({
      timestampMs: i,
      method: 'GET',
      path: '/ping',
      status: 200,
      durationMs: 5,
    }));
    const parsed = parseReplayText(JSON.stringify(arr));
    expect(parsed.entries.length).toBe(MAX_REPLAY_ENTRIES);
    expect(parsed.warnings.some((w) => w.includes('Truncated'))).toBe(true);
  });
});
