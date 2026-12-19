import { useEffect, useMemo, useRef, useState } from 'react';
import checkoutOutageRaw from '../../../examples/checkout-outage.har?raw';
import flashSaleLogRaw from '../../../examples/flash-sale-access-log.json?raw';
import {
  MAX_REPLAY_BYTES,
  parseReplayText,
  ReplayParseError,
  type ParsedReplay,
  type ReplayEntry,
} from '../../replay';
import type { MetricSample, NodeMetricsSnapshot, VisualPacketEvent } from '../../sim';
import { playUiAckSfx } from '../sfx';
import { StageCanvas } from './StageCanvas';

export interface ReplayPanelProps {
  showBubbles: boolean;
  reducedMotion: boolean;
}

function buildReplaySample(
  replay: ParsedReplay | null,
  cursorMs: number,
  sent: readonly ReplayEntry[],
): MetricSample {
  let ok = 0;
  let rl = 0;
  let err = 0;
  let blocked = 0;
  let timeout = 0;
  let p95 = 0;

  const recent = sent.slice(-40);
  if (recent.length > 0) {
    const durs = recent.map((e) => e.durationMs).sort((a, b) => a - b);
    p95 = durs[Math.min(durs.length - 1, Math.floor(durs.length * 0.95))] ?? 0;
  }

  for (const e of sent) {
    if (e.outcome === 'success') ok += 1;
    else if (e.outcome === '429') rl += 1;
    else if (e.outcome === 'blocked') blocked += 1;
    else if (e.outcome === 'timeout') timeout += 1;
    else err += 1;
  }

  const total = sent.length;
  const recentErrs = recent.filter((e) => e.outcome === '503' || e.outcome === 'timeout' || e.outcome === '429').length;
  const errRate = recent.length > 0 ? recentErrs / recent.length : 0;
  const rps = replay ? recent.length / Math.max(0.5, Math.min(5, cursorMs / 1000 || 1)) : 0;

  const mkNode = (id: string, kind: NodeMetricsSnapshot['kind'], label: string, load: number): NodeMetricsSnapshot => ({
    id,
    kind,
    label,
    status: 'ok',
    workers: 4,
    busy: Math.min(4, Math.ceil(load * 4)),
    busyFraction: Math.min(1, load),
    queueLength: Math.round(errRate * 20),
    queueCap: 40,
    queueFill: Math.min(1, errRate),
    dropped503: err + timeout,
    completed: ok,
    p95Ms: p95,
    errorRate: errRate,
    latencyFactor: 1,
  });

  const baseLoad = total > 0 ? Math.min(1, Math.max(0.08, p95 / 600)) : 0;
  const nodes: NodeMetricsSnapshot[] = [
    mkNode('waf', 'waf', 'WAF', blocked > 0 ? Math.min(1, 0.2 + blocked / Math.max(1, total)) : 0.1),
    mkNode('lb', 'lb', 'LB', baseLoad),
    mkNode('api-1', 'api', 'API-1', baseLoad),
    mkNode('db', 'db', 'DB', Math.min(1, baseLoad * 1.15)),
  ];

  const failedTotal = err + timeout;
  const droppedTotal = rl + blocked;
  return {
    timeS: cursorMs / 1000,
    rps,
    goodputRps: rps * (1 - errRate),
    errorRps: rps * errRate,
    p50Ms: p95 * 0.6,
    p95Ms: p95,
    p99Ms: p95 * 1.2,
    errorRate: errRate,
    arrivalsTotal: total,
    legitArrivalsTotal: Math.max(0, total - blocked),
    maliciousArrivalsTotal: blocked,
    succeededTotal: ok,
    failedTotal,
    droppedTotal,
    rateLimitedTotal: rl,
    blockedTotal: blocked,
    timeoutTotal: timeout,
    serverErrorTotal: err,
    inFlight: 0,
    totalAttempts: total,
    dbQueriesTotal: ok + err,
    cacheHitsTotal: 0,
    cacheMissesTotal: 0,
    cacheCoalescedTotal: 0,
    conservationDelta: total - (ok + failedTotal + droppedTotal),
    activeApiNodes: 1,
    bootingApiNodes: 0,
    drainingApiNodes: 0,
    revenueLoss: (err + timeout + rl) * 15,
    frustration: Math.min(1, errRate * 2),
    nodes,
  };
}

export function ReplayPanel({ showBubbles, reducedMotion }: ReplayPanelProps) {
  const [replay, setReplay] = useState<ParsedReplay | null>(null);
  const [sourceName, setSourceName] = useState<string>('No trace loaded');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [cursorMs, setCursorMs] = useState<number>(0);
  const [sentCount, setSentCount] = useState<number>(0);
  const [dragActive, setDragActive] = useState<boolean>(false);

  const pendingPacketsRef = useRef<VisualPacketEvent[]>([]);
  const idxRef = useRef<number>(0);
  const cursorRef = useRef<number>(0);
  const playingRef = useRef<boolean>(isPlaying);
  playingRef.current = isPlaying;
  const speedRef = useRef<number>(speed);
  speedRef.current = speed;
  const replayRef = useRef<ParsedReplay | null>(replay);
  replayRef.current = replay;

  const loadRaw = (name: string, text: string, byteSize?: number) => {
    try {
      const parsed = parseReplayText(text, byteSize);
      setReplay(parsed);
      setSourceName(name);
      setErrorMsg(null);
      idxRef.current = 0;
      cursorRef.current = 0;
      setCursorMs(0);
      setSentCount(0);
      pendingPacketsRef.current = [];
      setIsPlaying(true);
      playUiAckSfx();
    } catch (err) {
      setErrorMsg(
        err instanceof ReplayParseError
          ? err.message
          : 'Could not parse the dropped file.',
      );
      setIsPlaying(false);
    }
  };

  const handleFile = async (file: File) => {
    if (file.size > MAX_REPLAY_BYTES) {
      setErrorMsg(`File "${file.name}" exceeds the 10 MB offline safety limit.`);
      return;
    }
    const text = await file.text();
    loadRaw(file.name, text, file.size);
  };

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (ts: number) => {
      const dtMs = Math.min(80, Math.max(0, ts - lastTs));
      lastTs = ts;
      const cur = replayRef.current;

      if (cur && playingRef.current) {
        const nextMs = cursorRef.current + dtMs * speedRef.current;
        cursorRef.current = nextMs;
        let idx = idxRef.current;
        let emitted = 0;

        while (idx < cur.entries.length && cur.entries[idx]!.offsetMs <= nextMs) {
          const e = cur.entries[idx]!;
          idx += 1;
          emitted += 1;
          const target = e.outcome === 'blocked' ? 'waf' : 'api-1';
          pendingPacketsRef.current.push(
            { seq: e.index * 3 + 1, timeS: nextMs / 1000, fromNodeId: 'source', toNodeId: 'waf', outcome: e.outcome === 'blocked' ? 'blocked' : 'inflight', malicious: e.malicious, isRetry: false },
            ...(target === 'api-1'
              ? [
                  { seq: e.index * 3 + 2, timeS: nextMs / 1000, fromNodeId: 'waf', toNodeId: 'lb', outcome: e.outcome === '429' ? ('429' as const) : ('inflight' as const), malicious: e.malicious, isRetry: false },
                  { seq: e.index * 3 + 3, timeS: nextMs / 1000, fromNodeId: 'lb', toNodeId: 'api-1', outcome: e.outcome, malicious: e.malicious, isRetry: false },
                ]
              : []),
          );
          if (e.outcome === 'success' || e.outcome === '503') {
            pendingPacketsRef.current.push({
              seq: e.index * 3 + 4,
              timeS: nextMs / 1000,
              fromNodeId: 'api-1',
              toNodeId: 'db',
              outcome: e.outcome,
              malicious: e.malicious,
              isRetry: false,
            });
          }
        }

        idxRef.current = idx;
        if (emitted > 0) setSentCount(idx);
        setCursorMs(Math.min(cur.durationMs, nextMs));

        if (nextMs >= cur.durationMs) {
          setIsPlaying(false);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const sentEntries = useMemo(
    () => (replay ? replay.entries.slice(0, sentCount) : []),
    [replay, sentCount],
  );
  const sample = useMemo(
    () => buildReplaySample(replay, cursorMs, sentEntries),
    [replay, cursorMs, sentEntries],
  );

  return (
    <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '280px minmax(0, 1fr)', minHeight: 0, overflow: 'hidden' }}>
      <aside className="side-panel" aria-label="Replay trace loader">
        <div className="sec-bar">
          <span className="idx">RP</span>
          <span>Offline Trace Replay</span>
          <span className="rule" />
        </div>

        <p style={{ margin: 0, fontSize: 11.5, color: 'var(--mute)', lineHeight: 1.45 }}>
          Browsers cannot inspect another site&apos;s backend traffic, so this replays an exported <code>.har</code> or JSON access log locally with zero network calls.
        </p>

        <div
          className={`dropzone ${dragActive ? 'active' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const file = e.dataTransfer.files[0];
            if (file) void handleFile(file);
          }}
        >
          <span>Drop .har or .json trace (≤10 MB)</span>
          <label className="sys-btn" style={{ display: 'inline-flex', alignItems: 'center', marginTop: 6 }}>
            [ CHOOSE FILE ]
            <input
              type="file"
              accept=".har,.json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
          </label>
        </div>

        <div className="panel-block">
          <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, color: 'var(--dim)' }}>
            BUNDLED EXAMPLES
          </span>
          <button
            type="button"
            className="sys-btn"
            onClick={() => loadRaw('checkout-outage.har', checkoutOutageRaw)}
          >
            checkout-outage.har
          </button>
          <button
            type="button"
            className="sys-btn"
            onClick={() => loadRaw('flash-sale-access-log.json', flashSaleLogRaw)}
          >
            flash-sale-access-log.json
          </button>
        </div>

        {errorMsg && (
          <div className="fault-pill" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {replay && (
          <div className="panel-block" style={{ borderBottom: 0 }}>
            <div className="panel-row">
              <strong style={{ color: 'var(--ac-2)' }}>{sourceName}</strong>
              <span>{replay.format.toUpperCase()}</span>
            </div>
            <div className="panel-row tabular">
              <span style={{ color: 'var(--dim)' }}>PROGRESS</span>
              <span>{sentCount} / {replay.stats.total}</span>
            </div>
            <div className="panel-row tabular">
              <span style={{ color: 'var(--dim)' }}>2xx / 429 / 5xx</span>
              <span>{replay.stats.ok} / {replay.stats.rateLimited} / {replay.stats.errors}</span>
            </div>
            <div className="panel-row tabular">
              <span style={{ color: 'var(--dim)' }}>P95 LATENCY</span>
              <span>{replay.stats.p95Ms.toFixed(0)} ms</span>
            </div>
            <div className="panel-row" style={{ gap: 4 }}>
              <button
                type="button"
                className={`sys-btn ${isPlaying ? 'ok-active' : 'active'}`}
                style={{ flex: 1 }}
                onClick={() => setIsPlaying((p) => !p)}
              >
                {isPlaying ? 'PAUSE' : 'PLAY'}
              </button>
              <button
                type="button"
                className="sys-btn"
                onClick={() => {
                  idxRef.current = 0;
                  cursorRef.current = 0;
                  setCursorMs(0);
                  setSentCount(0);
                  pendingPacketsRef.current = [];
                  setIsPlaying(true);
                }}
              >
                RESTART
              </button>
              {[1, 2, 4].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`sys-btn ${speed === sp ? 'active' : ''}`}
                  style={{ padding: '0 6px' }}
                  onClick={() => setSpeed(sp)}
                >
                  {sp}×
                </button>
              ))}
            </div>
            {replay.warnings.map((w, i) => (
              <div key={i} style={{ fontFamily: 'var(--mono)', fontSize: 9.5, color: 'var(--warn)' }}>
                ! {w}
              </div>
            ))}
          </div>
        )}
      </aside>

      <div style={{ display: 'grid', gridTemplateRows: 'minmax(0, 1fr) 140px', minHeight: 0 }}>
        <StageCanvas
          presetId="ecommerce-checkout"
          sample={sample}
          baselineP95Ms={140}
          showBubbles={showBubbles}
          reducedMotion={reducedMotion}
          selectedNodeId={null}
          onSelectNode={() => {}}
          onSlowNode={() => {}}
          onCrashNode={() => {}}
          allowControls={false}
          rateLimiterEnabled={false}
          cacheCoalescing={false}
          pendingPacketsRef={pendingPacketsRef}
          isPlaying={isPlaying}
        />

        <div style={{ borderTop: '1px solid var(--line-2)', background: 'var(--bg-deep)', padding: 10, overflowY: 'auto', fontFamily: 'var(--mono)', fontSize: 10 }}>
          {sentEntries.length === 0 ? (
            <div style={{ color: 'var(--dim)' }}>Load a bundled example or drop a .har / .json file to replay requests through the character graph.</div>
          ) : (
            sentEntries.slice(-24).reverse().map((e) => (
              <div key={e.index} style={{ display: 'grid', gridTemplateColumns: '64px 52px 46px 1fr 64px', gap: 8, padding: '2px 0', borderBottom: '1px solid var(--line)' }}>
                <span className="tabular" style={{ color: 'var(--dim)' }}>+{(e.offsetMs / 1000).toFixed(2)}s</span>
                <span style={{ color: 'var(--ac-2)' }}>{e.method}</span>
                <span style={{ color: e.status >= 400 || e.status === 0 ? '#ff8ca0' : 'var(--ok)' }}>{e.status}</span>
                <span style={{ color: 'var(--tx)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.path}</span>
                <span className="tabular" style={{ textAlign: 'right', color: 'var(--mute)' }}>{e.durationMs.toFixed(0)}ms</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
