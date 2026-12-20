import { describe, expect, it } from 'vitest';
import checkoutOutageRaw from '../../../examples/checkout-outage.har?raw';
import flashSaleLogRaw from '../../../examples/flash-sale-access-log.json?raw';
import messagingCdnRaw from '../../../examples/messaging-cdn-trace.har?raw';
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

  it('infers website profile (CDN, redirects, messaging, external host, and plain http warning)', () => {
    const har = JSON.stringify({
      log: {
        version: '1.2',
        entries: [
          {
            startedDateTime: 'bad-date',
            time: 12,
            request: { method: 'GET', url: 'http://legacy.example/login' },
            response: { status: 302, bodySize: 0 },
            timings: { dns: 8, wait: 10, receive: 2 },
          },
          {
            startedDateTime: '2026-12-20T09:00:01.000Z',
            time: 9,
            request: { method: 'GET', url: 'http://legacy.example/static/app.js' },
            response: {
              status: 200,
              bodySize: 1200,
              headers: [{ name: 'CF-Cache-Status', value: 'HIT' }],
            },
            timings: { wait: 6, receive: 3 },
          },
          {
            startedDateTime: '2026-12-20T09:00:02.000Z',
            time: 30,
            request: { method: 'GET', url: 'https://chat.other.example/ws/messages' },
            response: { status: 404, bodySize: 90 },
            timings: { wait: 25, receive: 5 },
          },
        ],
      },
    });
    const parsed = parseReplayText(har);
    expect(parsed.siteProfile.primaryHost).toBe('legacy.example');
    expect(parsed.siteProfile.externalHosts).toEqual(['chat.other.example']);
    expect(parsed.siteProfile.hasDns).toBe(true);
    expect(parsed.siteProfile.hasCdn).toBe(true);
    expect(parsed.siteProfile.hasServer).toBe(true);
    expect(parsed.siteProfile.hasExternal).toBe(true);
    expect(parsed.siteProfile.hasPlainHttp).toBe(true);
    expect(parsed.siteProfile.hasTls).toBe(false);
    expect(parsed.siteProfile.siteKind).toBe('messaging');
    expect(parsed.stats.redirects).toBe(1);
    expect(parsed.stats.cacheHits).toBe(1);
    expect(parsed.stats.clientErrors).toBe(1);
    expect(parsed.warnings.some((w) => w.includes('unencrypted http://'))).toBe(true);
  });

  it('parses all three bundled example traces cleanly', () => {
    const checkout = parseReplayText(checkoutOutageRaw);
    expect(checkout.siteProfile.hasDns).toBe(true);
    expect(checkout.siteProfile.hasWaf).toBe(true);
    expect(checkout.siteProfile.hasTls).toBe(true);
    expect(checkout.siteProfile.hasExternal).toBe(true);
    expect(checkout.siteProfile.externalLabel).toBe('Payment');

    const flash = parseReplayText(flashSaleLogRaw);
    expect(flash.siteProfile.hasWaf).toBe(true);
    expect(flash.siteProfile.hasCache).toBe(true);
    expect(flash.siteProfile.hasExternal).toBe(true);

    const msg = parseReplayText(messagingCdnRaw);
    expect(msg.siteProfile.siteKind).toBe('messaging');
    expect(msg.siteProfile.hasCdn).toBe(true);
    expect(msg.siteProfile.hasServer).toBe(true);
    expect(msg.siteProfile.hasExternal).toBe(true);
    expect(msg.stats.redirects).toBe(1);
    expect(msg.stats.cacheHits).toBe(3);
  });

  it('prefers HAR page host over CDN frequency and recognizes extensionless CSS via mimeType', () => {
    const har = '\uFEFF' + JSON.stringify({
      log: {
        version: '1.2',
        pages: [{ title: 'http://www.igvita.com/' }],
        entries: [
          {
            startedDateTime: '2012-08-28T05:14:24.803Z',
            time: 121,
            request: { method: 'GET', url: 'http://www.igvita.com/' },
            response: { status: 200, bodySize: 3625, content: { size: 9521, mimeType: 'text/html' } },
            timings: { dns: -1, wait: 112, receive: 6 },
          },
          {
            startedDateTime: '2012-08-28T05:14:25.011Z',
            time: 10,
            request: { method: 'GET', url: 'http://fonts.googleapis.com/css?family=Open+Sans' },
            response: { status: 200, bodySize: 0, content: { size: 542, mimeType: 'text/css' } },
            timings: { dns: -1, wait: -1, receive: 2 },
          },
          {
            startedDateTime: '2012-08-28T05:14:25.017Z',
            time: 31,
            request: { method: 'GET', url: 'http://1-ps.googleusercontent.com/style.css' },
            response: { status: 304, bodySize: 0, headers: [{ name: 'Age', value: '83556' }], content: { size: 14679, mimeType: 'text/css' } },
            timings: { dns: -1, wait: 24, receive: 2 },
          },
          {
            startedDateTime: '2012-08-28T05:14:25.021Z',
            time: 30,
            request: { method: 'GET', url: 'http://1-ps.googleusercontent.com/app.js' },
            response: { status: 304, bodySize: 0, headers: [{ name: 'Age', value: '225828' }], content: { size: 11831, mimeType: 'text/javascript' } },
            timings: { dns: -1, wait: 27, receive: 1 },
          },
          {
            startedDateTime: '2012-08-28T05:14:25.123Z',
            time: 91,
            request: { method: 'GET', url: 'http://1-ps.googleusercontent.com/beacon?ok=1' },
            response: { status: 204, bodySize: 0, content: { size: 0, mimeType: 'text/plain' } },
            timings: { dns: -1, wait: 70, receive: 7 },
          },
        ],
      },
    });
    const parsed = parseReplayText(har);
    expect(parsed.siteProfile.primaryHost).toBe('www.igvita.com');
    expect(parsed.siteProfile.externalHosts).toContain('1-ps.googleusercontent.com');
    expect(parsed.siteProfile.externalHosts).not.toContain('www.igvita.com');
    expect(parsed.siteProfile.staticCount).toBe(3);
    expect(parsed.siteProfile.hasDb).toBe(false);
    expect(parsed.siteProfile.hasPlainHttp).toBe(true);
    expect(parsed.siteProfile.hasTls).toBe(false);
    expect(parsed.stats.cacheHits).toBe(2);
    expect(parsed.entries[1]!.sizeBytes).toBe(542);
  });

  it('parses wrapped JSON objects, NDJSON lines, and Nginx/Apache CLF access logs', () => {
    const wrapped = parseReplayText(JSON.stringify({
      requests: [
        { ts: 1000, verb: 'post', endpoint: '/api/login', statusCode: '403', responseTime: '14' },
        { ts: 1200, verb: 'get', endpoint: '/api/items', statusCode: '200', responseTime: '48' },
      ],
    }));
    expect(wrapped.format).toBe('json-log');
    expect(wrapped.entries.length).toBe(2);
    expect(wrapped.entries[0]!.status).toBe(403);
    expect(wrapped.entries[0]!.durationMs).toBe(14);

    const ndjson = parseReplayText(
      '{"url":"/a","status":200,"latencyMs":20}\n{"url":"/b","status":429,"latencyMs":5}\n',
    );
    expect(ndjson.format).toBe('ndjson');
    expect(ndjson.entries.length).toBe(2);
    expect(ndjson.stats.rateLimited).toBe(1);

    const clf = parseReplayText([
      '# comment line',
      '127.0.0.1 - - [20/Dec/2026:12:00:00 +0000] "GET /api/catalog HTTP/1.1" 200 1234',
      '127.0.0.1 - - [20/Dec/2026:12:00:01 +0000] "POST /api/login HTTP/1.1" 403 80',
      '127.0.0.1 - - [20/Dec/2026:12:00:02 +0000] "GET /favicon.ico HTTP/1.1" 404 -',
    ].join('\n'));
    expect(clf.format).toBe('access-log');
    expect(clf.entries.length).toBe(3);
    expect(clf.entries[1]!.malicious).toBe(true);
    expect(clf.stats.clientErrors).toBe(1);
    expect(clf.entries[2]!.sizeBytes).toBe(0);
  });

  it('parses single structured JSON error logs, CSV logs, and timestamped plain-text app logs', () => {
    const singleErr = parseReplayText(JSON.stringify({
      timestamp: '2022-12-23T12:34:56Z',
      level: 'error',
      message: 'There was an error processing the request',
      request_id: '1234567890',
      user_id: 'abcdefghij',
    }));
    expect(singleErr.format).toBe('json-log');
    expect(singleErr.entries.length).toBe(1);
    expect(singleErr.entries[0]!.method).toBe('ERROR');
    expect(singleErr.entries[0]!.status).toBe(500);
    expect(singleErr.entries[0]!.outcome).toBe('503');
    expect(singleErr.entries[0]!.path).toBe('There was an error processing the request');

    const wrappedLevels = parseReplayText(JSON.stringify({
      logs: [
        { timestamp: '2026-12-20T12:00:00Z', level: 'info', message: 'Boot complete' },
        { timestamp: '2026-12-20T12:00:01Z', level: 'warn', message: 'Retrying db connection' },
        { timestamp: '2026-12-20T12:00:02Z', level: 'fatal', message: 'Pool exhausted' },
      ],
    }));
    expect(wrappedLevels.entries[0]!.status).toBe(200);
    expect(wrappedLevels.entries[1]!.method).toBe('WARN');
    expect(wrappedLevels.entries[1]!.status).toBe(200);
    expect(wrappedLevels.entries[2]!.status).toBe(500);

    const csv = parseReplayText([
      'timestamp,method,path,status,durationMs',
      '2026-12-20T12:00:00Z,GET,"/api/items",200,45',
      '2026-12-20T12:00:01Z,POST,"/api/checkout",503,610',
    ].join('\n'));
    expect(csv.format).toBe('csv');
    expect(csv.entries.length).toBe(2);
    expect(csv.entries[1]!.status).toBe(503);
    expect(csv.entries[1]!.durationMs).toBe(610);

    const plain = parseReplayText([
      '2026-12-20T12:34:56Z ERROR Connection timeout',
      '[2026-12-20 12:34:57] WARN Retrying request',
      '2026-12-20T12:34:58Z INFO Recovered cleanly',
    ].join('\n'));
    expect(plain.format).toBe('access-log');
    expect(plain.entries.length).toBe(3);
    expect(plain.entries[0]!.status).toBe(500);
    expect(plain.entries[1]!.method).toBe('WARN');
    expect(plain.entries[2]!.status).toBe(200);
  });

  it('rejects non-log JSON datasets instead of fabricating fake GET / 200 entries', () => {
    const orders = JSON.stringify([
      {
        OrderID: 'ORD0000001',
        OrderDate: '2023-01-31',
        CustomerID: 'CUST001504',
        ProductName: 'Drone Mini',
        TotalAmount: '319.86',
        OrderStatus: 'Delivered',
      },
      {
        OrderID: 'ORD0000002',
        OrderDate: '2023-12-30',
        CustomerID: 'CUST000178',
        ProductName: 'Microphone',
        TotalAmount: '259.64',
        OrderStatus: 'Delivered',
      },
    ]);
    expect(() => parseReplayText(orders)).toThrowError(ReplayParseError);
    expect(() => parseReplayText('[{"foo":"bar"}]')).toThrowError(ReplayParseError);
    expect(() => parseReplayText('{"foo":"bar"}\n{"baz":123}\n')).toThrowError(ReplayParseError);
    // Reject business objects that happen to share string field names like "status" or "code"
    expect(() => parseReplayText(JSON.stringify({
      items: [{ id: 'PRJ-101', name: 'Harbour', status: 'active', code: 'SKU-1' }],
    }))).toThrowError(ReplayParseError);
    expect(() => parseReplayText(JSON.stringify({
      datasets: { customers: { fields: [{ name: 'id', type: 'string' }] } },
    }))).toThrowError(ReplayParseError);
    expect(() => parseReplayText('date,code\n2026-12-20,SKU-1\n')).toThrowError(ReplayParseError);
  });

  it('counts 4xx clientErrors separately from 5xx serverErrors and keeps /orders off fake Payment', () => {
    const parsed = parseReplayText(JSON.stringify([
      { timestamp: '2026-12-20T09:00:00Z', method: 'POST', url: 'https://example.test/api/orders', status: 400, durationMs: 24 },
      { timestamp: '2026-12-20T09:00:01Z', method: 'GET', url: 'https://example.test/api/missing', status: 404, durationMs: 19 },
      { timestamp: '2026-12-20T09:00:02Z', method: 'GET', url: 'https://example.test/api/reports', status: 500, durationMs: 75 },
      { timestamp: '2026-12-20T09:00:03Z', method: 'GET', url: 'https://example.test/old', status: 302, durationMs: 18 },
      { timestamp: '2026-12-20T09:00:04Z', method: 'GET', url: 'https://example.test/new', status: 200, durationMs: 31 },
    ]));
    expect(parsed.stats.clientErrors).toBe(2);
    expect(parsed.stats.serverErrors).toBe(1);
    expect(parsed.stats.redirects).toBe(1);
    expect(parsed.stats.ok).toBe(2);
    expect(parsed.siteProfile.hasExternal).toBe(false);
    expect(parsed.siteProfile.hasDb).toBe(true);
  });
});
