import { useEffect, useMemo, useRef, useState } from 'react';
import checkoutOutageRaw from '../../../examples/checkout-outage.har?raw';
import flashSaleLogRaw from '../../../examples/flash-sale-access-log.json?raw';
import messagingCdnRaw from '../../../examples/messaging-cdn-trace.har?raw';
import {
  MAX_REPLAY_BYTES,
  parseReplayText,
  ReplayParseError,
  type ParsedReplay,
  type ReplayEntry,
  type ReplaySiteProfile,
} from '../../replay';
import type { MetricSample, NodeMetricsSnapshot, VisualPacketEvent } from '../../sim';
import { playUiAckSfx } from '../sfx';
import { ReplayExtraChars } from './ReplayExtraChars';
import { StageCanvas } from './StageCanvas';

export interface ReplayAttackState {
  credStuffing: boolean;
  ddos: boolean;
  wafEnabled: boolean;
  hasTls: boolean;
}

export interface ReplayPanelProps {
  showBubbles: boolean;
  reducedMotion: boolean;
  onAttackStateChange?: (state: ReplayAttackState) => void;
}

const MAX_PACKETS_PER_FRAME = 60;
const RECENT_WINDOW_MS = 4000;
const RPS_WINDOW_MS = 2000;

function mkNode(
  id: string,
  kind: NodeMetricsSnapshot['kind'],
  label: string,
  load: number,
  completed: number,
  dropped503: number,
  p95Ms: number,
  errRate: number,
): NodeMetricsSnapshot {
  const clampedLoad = Math.max(0, Math.min(1, load));
  return {
    id,
    kind,
    label,
    status: 'ok',
    workers: 4,
    busy: Math.min(4, Math.ceil(clampedLoad * 4)),
    busyFraction: clampedLoad,
    queueLength: Math.round(errRate * 20),
    queueCap: 40,
    queueFill: Math.min(1, errRate),
    dropped503,
    completed,
    p95Ms,
    errorRate: errRate,
    latencyFactor: 1,
  };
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
  let serverErrs = 0;
  let maliciousCount = 0;
  let cacheHits = 0;
  let staticReqs = 0;
  let realtimeReqs = 0;
  let externalReqs = 0;
  let authReqs = 0;
  let dynamicReqs = 0;
  let dbErrs = 0;
  let p95 = 0;

  const recent = sent.slice(-40);
  if (recent.length > 0) {
    const durs = recent.map((e) => e.durationMs).sort((a, b) => a - b);
    p95 = durs[Math.min(durs.length - 1, Math.floor(durs.length * 0.95))] ?? 0;
  }

  let rpsCount = 0;
  let recentFailures = 0;
  let recentTotal = 0;
  for (let i = sent.length - 1; i >= 0; i -= 1) {
    const e = sent[i]!;
    if (cursorMs - e.offsetMs <= RPS_WINDOW_MS) rpsCount += 1;
    if (recentTotal < 40) {
      recentTotal += 1;
      if (e.status >= 500 || e.status === 0 || e.status === 429) recentFailures += 1;
    }
    if (cursorMs - e.offsetMs > RPS_WINDOW_MS && recentTotal >= 40) break;
  }

  for (const e of sent) {
    if (e.outcome === 'success') ok += 1;
    else if (e.outcome === '429') rl += 1;
    else if (e.outcome === 'blocked') blocked += 1;
    else if (e.outcome === 'timeout') timeout += 1;
    else err += 1;

    if (e.status >= 500 || e.status === 0) serverErrs += 1;
    if (e.malicious) maliciousCount += 1;
    if (e.isCacheHit) cacheHits += 1;
    if (e.isStaticAsset) staticReqs += 1;
    if (e.isRealtimePath) realtimeReqs += 1;
    if (e.isExternalHost || e.isPaymentPath) externalReqs += 1;
    if (e.isAuthPath) authReqs += 1;
    if (!e.isStaticAsset && !e.isCacheHit) {
      dynamicReqs += 1;
      if (e.status >= 500 || e.status === 0) dbErrs += 1;
    }
  }

  const total = sent.length;
  const errRate = recentTotal > 0 ? recentFailures / recentTotal : 0;
  const effectiveWindowS = Math.max(0.5, Math.min(RPS_WINDOW_MS, Math.max(500, cursorMs)) / 1000);
  const rps = replay && total > 0 ? rpsCount / effectiveWindowS : 0;
  const baseLoad = total > 0 ? Math.min(1, Math.max(0.06, p95 / 600)) : 0;

  const profile: ReplaySiteProfile | undefined = replay?.siteProfile;
  const nodes: NodeMetricsSnapshot[] = [];

  if (!profile) {
    nodes.push(
      mkNode('waf', 'waf', 'WAF', 0.05, 0, 0, 0, 0),
      mkNode('lb', 'lb', 'LB', 0, 0, 0, 0, 0),
      mkNode('api-1', 'api', 'API-1', 0, 0, 0, 0, 0),
      mkNode('db', 'db', 'DB', 0, 0, 0, 0, 0),
    );
  } else {
    if (profile.hasDns) {
      nodes.push(mkNode('dns', 'dns', 'DNS', total > 0 ? Math.min(0.65, baseLoad * 0.45) : 0, total, 0, Math.min(p95, 45), 0));
    }
    if (profile.hasWaf) {
      const wafLoad = blocked > 0 ? Math.min(1, 0.25 + blocked / Math.max(1, total)) : total > 0 ? 0.1 : 0;
      nodes.push(mkNode('waf', 'waf', 'WAF', wafLoad, blocked, 0, Math.min(p95, 30), 0));
    }
    if (profile.hasTls) {
      const tlsLoad = authReqs > 0 ? Math.min(1, 0.2 + (authReqs / Math.max(1, total)) * 0.9) : total > 0 ? Math.min(0.7, baseLoad * 0.5) : 0;
      nodes.push(mkNode('tls', 'encryption', 'Auth TLS', tlsLoad, ok + authReqs, 0, Math.min(p95, 80), 0));
    }
    nodes.push(mkNode('lb', 'lb', 'LB', baseLoad * 0.75, total - blocked, rl, p95 * 0.25, rl / Math.max(1, total)));
    nodes.push(mkNode('api-1', 'api', 'API-1', baseLoad, ok, serverErrs, p95, errRate));
    if (profile.hasCache) {
      const cacheLoad = total > 0 ? Math.min(1, (cacheHits + staticReqs) / Math.max(1, total) + 0.08) : 0;
      nodes.push(mkNode('cache', 'cache', 'Cache', cacheLoad, cacheHits + staticReqs, 0, Math.min(p95, 35), 0));
    }
    if (profile.hasServer) {
      const srvLoad = realtimeReqs > 0 ? Math.min(1, 0.18 + (realtimeReqs / Math.max(1, total)) * 0.85) : 0;
      nodes.push(mkNode('server', 'server', profile.serverLabel, srvLoad, realtimeReqs, 0, p95 * 0.8, 0));
    }
    if (profile.hasDb) {
      const dbLoad = dynamicReqs > 0 ? Math.min(1, (dynamicReqs / Math.max(1, total)) * Math.max(0.18, baseLoad * 1.15)) : 0;
      nodes.push(mkNode('db', 'db', 'DB', dbLoad, Math.max(0, dynamicReqs - dbErrs), dbErrs, p95, dbErrs / Math.max(1, dynamicReqs)));
    }
    if (profile.hasExternal) {
      const extLoad = externalReqs > 0 ? Math.min(1, 0.2 + (externalReqs / Math.max(1, total)) * 0.9) : 0;
      nodes.push(mkNode('external', 'external', profile.externalLabel, extLoad, externalReqs, 0, p95 * 0.95, 0));
    }
  }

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
    legitArrivalsTotal: Math.max(0, total - maliciousCount),
    maliciousArrivalsTotal: maliciousCount,
    succeededTotal: ok,
    failedTotal,
    droppedTotal,
    rateLimitedTotal: rl,
    blockedTotal: blocked,
    timeoutTotal: timeout,
    serverErrorTotal: err,
    inFlight: 0,
    totalAttempts: total,
    dbQueriesTotal: dynamicReqs,
    cacheHitsTotal: cacheHits,
    cacheMissesTotal: Math.max(0, dynamicReqs - cacheHits),
    cacheCoalescedTotal: 0,
    conservationDelta: total - (ok + failedTotal + droppedTotal),
    activeApiNodes: 1,
    bootingApiNodes: 0,
    drainingApiNodes: 0,
    revenueLoss: (serverErrs + rl) * 15,
    frustration: Math.min(1, errRate * 2),
    nodes,
  };
}

function emitEntryPackets(
  queue: VisualPacketEvent[],
  e: ReplayEntry,
  profile: ReplaySiteProfile,
  timeS: number,
): void {
  const isRetry = false;
  let seq = e.index * 8 + 1;
  const push = (fromNodeId: string, toNodeId: string, outcome: VisualPacketEvent['outcome']) => {
    queue.push({ seq: seq++, timeS, fromNodeId, toNodeId, outcome, malicious: e.malicious, isRetry });
  };

  let cur = 'source';
  if (profile.hasDns) {
    push(cur, 'dns', 'inflight');
    cur = 'dns';
  }
  if (profile.hasWaf) {
    if (e.outcome === 'blocked') {
      push(cur, 'waf', 'blocked');
      return;
    }
    push(cur, 'waf', 'inflight');
    cur = 'waf';
  } else if (e.outcome === 'blocked') {
    push(cur, profile.hasTls ? 'tls' : 'lb', 'blocked');
    return;
  }
  if (profile.hasTls) {
    push(cur, 'tls', 'inflight');
    cur = 'tls';
  }
  push(cur, 'lb', e.outcome === '429' ? '429' : 'inflight');
  push('lb', 'api-1', e.outcome);

  if (e.isCacheHit && profile.hasCache) {
    push('api-1', 'cache', 'success');
    return;
  }
  if (e.isRealtimePath && profile.hasServer) {
    push('api-1', 'server', e.outcome);
    return;
  }
  if ((e.isPaymentPath || e.isExternalHost) && profile.hasExternal) {
    push('api-1', 'external', e.outcome);
    return;
  }
  if (profile.hasCache && (e.isStaticAsset || !profile.hasDb)) {
    push('api-1', 'cache', e.outcome);
    return;
  }
  if (profile.hasDb) {
    push('api-1', 'db', e.outcome);
  }
}

export function ReplayPanel({
  showBubbles,
  reducedMotion,
  onAttackStateChange,
}: ReplayPanelProps) {
  const [replay, setReplay] = useState<ParsedReplay | null>(null);
  const [sourceName, setSourceName] = useState<string>('No trace loaded');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [cursorMs, setCursorMs] = useState<number>(0);
  const [sentCount, setSentCount] = useState<number>(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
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
      setSelectedNodeId(null);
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
    try {
      const text = await file.text();
      loadRaw(file.name, text, file.size);
    } catch {
      setErrorMsg(`Could not read "${file.name}". Check file permissions and try again.`);
      setIsPlaying(false);
    }
  };

  const seekTo = (targetMs: number) => {
    const cur = replayRef.current;
    if (!cur) return;
    const clamped = Math.max(0, Math.min(cur.durationMs, targetMs));
    let lo = 0;
    let hi = cur.entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cur.entries[mid]!.offsetMs <= clamped) lo = mid + 1;
      else hi = mid;
    }
    idxRef.current = lo;
    cursorRef.current = clamped;
    pendingPacketsRef.current = [];
    setCursorMs(clamped);
    setSentCount(lo);
  };

  const handlePlayToggle = () => {
    if (!replay) return;
    if (!isPlaying && cursorRef.current >= replay.durationMs) {
      seekTo(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((p) => !p);
  };

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (ts: number) => {
      const dtMs = Math.min(80, Math.max(0, ts - lastTs));
      lastTs = ts;
      const cur = replayRef.current;

      if (cur && playingRef.current) {
        const nextMs = Math.min(cur.durationMs, cursorRef.current + dtMs * speedRef.current);
        cursorRef.current = nextMs;
        let idx = idxRef.current;
        let emitted = 0;
        let visualPacketsAdded = 0;

        while (idx < cur.entries.length && cur.entries[idx]!.offsetMs <= nextMs) {
          const e = cur.entries[idx]!;
          idx += 1;
          emitted += 1;
          if (visualPacketsAdded < MAX_PACKETS_PER_FRAME) {
            const before = pendingPacketsRef.current.length;
            emitEntryPackets(pendingPacketsRef.current, e, cur.siteProfile, nextMs / 1000);
            visualPacketsAdded += pendingPacketsRef.current.length - before;
          }
        }

        idxRef.current = idx;
        if (emitted > 0) setSentCount(idx);
        setCursorMs(nextMs);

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

  // Derive live Replay attacker & auxiliary-character signals strictly from sent trace entries.
  const liveSignals = useMemo(() => {
    let stealerActive = false;
    let ddosActive = false;
    let cdnHits = 0;
    let cdnTotal = 0;
    let redirectCount = 0;
    let sawBlocked = false;
    for (let i = sentEntries.length - 1; i >= 0; i -= 1) {
      const e = sentEntries[i]!;
      const inRecent = cursorMs - e.offsetMs <= RECENT_WINDOW_MS;
      if (inRecent && (e.malicious || e.status === 403 || (e.status === 401 && e.isAuthPath))) {
        stealerActive = true;
      }
      if (inRecent && e.status === 429) {
        ddosActive = true;
      }
      if (e.malicious || e.status === 403) sawBlocked = true;
      if (e.isCacheHit) cdnHits += 1;
      if (e.isStaticAsset || e.isCacheHit) cdnTotal += 1;
      if (e.isRedirect) redirectCount += 1;
    }
    const profile = replay?.siteProfile;
    const wafEffective = Boolean(profile?.hasWaf && sawBlocked);
    const hasTls = Boolean(profile?.hasTls && !profile?.hasPlainHttp);
    return {
      stealerActive,
      ddosActive,
      wafEffective,
      hasTls,
      cdnHits,
      cdnTotal,
      redirectCount,
    };
  }, [sentEntries, cursorMs, replay]);

  useEffect(() => {
    onAttackStateChange?.({
      credStuffing: liveSignals.stealerActive,
      ddos: liveSignals.ddosActive,
      wafEnabled: liveSignals.wafEffective,
      hasTls: liveSignals.hasTls,
    });
  }, [
    liveSignals.stealerActive,
    liveSignals.ddosActive,
    liveSignals.wafEffective,
    liveSignals.hasTls,
    onAttackStateChange,
  ]);

  useEffect(() => {
    return () => {
      onAttackStateChange?.({ credStuffing: false, ddos: false, wafEnabled: false, hasTls: false });
    };
  }, [onAttackStateChange]);

  const profile = replay?.siteProfile;

  return (
    <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '296px minmax(0, 1fr)', minHeight: 0, overflow: 'hidden' }}>
      <aside className="side-panel" aria-label="Replay trace loader">
        <div className="sec-bar">
          <span className="idx">RP</span>
          <span>Offline Trace Replay</span>
          <span className="rule" />
        </div>

        <p style={{ margin: 0, fontSize: 11.5, color: 'var(--mute)', lineHeight: 1.45 }}>
          Read-only replay of an exported <code>.har</code> or JSON access log. Characters adapt to the website&apos;s real traffic with zero network calls.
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
                e.target.value = '';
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
          <button
            type="button"
            className="sys-btn"
            onClick={() => loadRaw('messaging-cdn-trace.har', messagingCdnRaw)}
          >
            messaging-cdn-trace.har
          </button>
        </div>

        {errorMsg && (
          <div className="fault-pill" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {replay && profile && (
          <div className="panel-block" style={{ borderBottom: 0 }}>
            <div className="panel-row">
              <strong style={{ color: 'var(--ac-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {sourceName}
              </strong>
              <span>{replay.format.toUpperCase()}</span>
            </div>

            <div className="replay-profile-bar">
              <span className="replay-tag">{profile.primaryHost}</span>
              <span className="replay-tag is-kind">{profile.siteKind.toUpperCase()}</span>
              <span className={`replay-tag ${profile.hasPlainHttp ? 'is-bad' : profile.hasTls ? 'is-tls' : ''}`}>
                {profile.hasPlainHttp ? 'HTTP!' : profile.hasTls ? 'HTTPS' : 'NO SCHEME'}
              </span>
              {profile.hasCdn && <span className="replay-tag is-tls">CDN</span>}
              {profile.redirectCount > 0 && <span className="replay-tag is-warn">3XX×{profile.redirectCount}</span>}
            </div>

            {profile.externalHosts.length > 0 && (
              <div style={{ fontFamily: 'var(--mono)', fontSize: 9, color: 'var(--dim)', lineHeight: 1.4 }}>
                EXT: {profile.externalHosts.slice(0, 3).join(', ')}
                {profile.externalHosts.length > 3 ? ` +${profile.externalHosts.length - 3}` : ''}
              </div>
            )}

            <div className="panel-row tabular">
              <span style={{ color: 'var(--dim)' }}>PROGRESS</span>
              <span>{sentCount} / {replay.stats.total}</span>
            </div>
            <div className="panel-row tabular">
              <span style={{ color: 'var(--dim)' }}>2xx / 3xx / 4xx</span>
              <span>{replay.stats.ok} / {replay.stats.redirects} / {replay.stats.clientErrors}</span>
            </div>
            <div className="panel-row tabular">
              <span style={{ color: 'var(--dim)' }}>429 / 5xx / TO</span>
              <span>{replay.stats.rateLimited} / {replay.stats.errors} / {replay.stats.aborted}</span>
            </div>
            <div className="panel-row tabular">
              <span style={{ color: 'var(--dim)' }}>P95 LATENCY</span>
              <span>{replay.stats.p95Ms.toFixed(0)} ms</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div className="panel-row tabular" style={{ fontSize: 9.5, color: 'var(--dim)' }}>
                <span>SCRUB</span>
                <span>{(cursorMs / 1000).toFixed(1)}s / {(replay.durationMs / 1000).toFixed(1)}s</span>
              </div>
              <input
                type="range"
                className="hw-slider-input"
                min={0}
                max={replay.durationMs}
                step={50}
                value={Math.min(replay.durationMs, cursorMs)}
                aria-label="Replay timeline scrubber"
                onChange={(e) => seekTo(Number(e.target.value))}
              />
            </div>

            <div className="panel-row" style={{ gap: 4 }}>
              <button
                type="button"
                className={`sys-btn ${isPlaying ? 'ok-active' : 'active'}`}
                style={{ flex: 1 }}
                onClick={handlePlayToggle}
              >
                {isPlaying ? 'PAUSE' : cursorMs >= replay.durationMs ? 'REPLAY' : 'PLAY'}
              </button>
              <button
                type="button"
                className="sys-btn"
                onClick={() => {
                  seekTo(0);
                  setIsPlaying(true);
                }}
              >
                ↺
              </button>
              {[1, 2, 4, 8].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`sys-btn ${speed === sp ? 'active' : ''}`}
                  style={{ padding: '0 5px' }}
                  onClick={() => setSpeed(sp)}
                >
                  {sp}×
                </button>
              ))}
            </div>
            {replay.warnings.map((w, i) => (
              <div key={i} style={{ fontFamily: 'var(--mono)', fontSize: 9.5, color: 'var(--warn)', lineHeight: 1.35 }}>
                ! {w}
              </div>
            ))}
          </div>
        )}
      </aside>

      <div style={{ display: 'grid', gridTemplateRows: 'minmax(0, 1fr) 144px', minHeight: 0 }}>
        <StageCanvas
          presetId="custom-architect"
          sample={sample}
          baselineP95Ms={140}
          showBubbles={showBubbles}
          reducedMotion={reducedMotion}
          selectedNodeId={selectedNodeId}
          onSelectNode={setSelectedNodeId}
          onSlowNode={() => {}}
          onCrashNode={() => {}}
          allowControls={false}
          allowDragging={false}
          rateLimiterEnabled={false}
          cacheCoalescing={false}
          credStuffingActive={liveSignals.stealerActive}
          ddosActive={liveSignals.ddosActive}
          wafEnabled={liveSignals.wafEffective}
          extraLayer={
            profile ? (
              <ReplayExtraChars
                showCdn={profile.hasCdn && liveSignals.cdnTotal > 0}
                cdnHits={liveSignals.cdnHits}
                cdnTotal={liveSignals.cdnTotal}
                showRedirect={profile.redirectCount > 0 && liveSignals.redirectCount > 0}
                redirectCount={liveSignals.redirectCount}
                sourcePos={{ x: 76, y: 215 }}
                lbPos={{ x: 458, y: 215 }}
                cachePos={profile.hasCache ? { x: 752, y: profile.hasExternal || profile.hasServer ? 120 : 215 } : undefined}
                showBubbles={showBubbles}
                reducedMotion={reducedMotion}
              />
            ) : null
          }
          pendingPacketsRef={pendingPacketsRef}
          isPlaying={isPlaying}
        />

        <div style={{ borderTop: '1px solid var(--line-2)', background: 'var(--bg-deep)', padding: 10, overflowY: 'auto', fontFamily: 'var(--mono)', fontSize: 10 }}>
          {sentEntries.length === 0 ? (
            <div style={{ color: 'var(--dim)' }}>Load a bundled example or drop a .har / .json file to replay requests through the website&apos;s inferred character graph.</div>
          ) : (
            sentEntries.slice(-30).reverse().map((e) => (
              <div
                key={e.index}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '64px 48px 42px 1fr 56px 56px',
                  gap: 8,
                  padding: '2px 0',
                  borderBottom: '1px solid var(--line)',
                }}
              >
                <span className="tabular" style={{ color: 'var(--dim)' }}>+{(e.offsetMs / 1000).toFixed(2)}s</span>
                <span style={{ color: 'var(--ac-2)' }}>{e.method}</span>
                <span
                  style={{
                    color:
                      e.status >= 500 || e.status === 0 || e.status === 429 || e.status === 403
                        ? '#ff8ca0'
                        : e.isRedirect || e.isClientError
                          ? '#e8b85f'
                          : e.isCacheHit
                            ? '#7dd3fc'
                            : 'var(--ok)',
                  }}
                >
                  {e.status}
                </span>
                <span style={{ color: 'var(--tx)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {e.isExternalHost && e.host ? `[${e.host}] ` : ''}{e.path}
                </span>
                <span style={{ color: 'var(--dim)', textAlign: 'right', fontSize: 9 }}>
                  {e.isCacheHit ? 'HIT' : e.isRedirect ? '3XX' : e.isStaticAsset ? 'CDN' : e.isAuthPath ? 'AUTH' : e.isPaymentPath ? 'PAY' : e.isRealtimePath ? 'RT' : ''}
                </span>
                <span className="tabular" style={{ textAlign: 'right', color: 'var(--mute)' }}>{e.durationMs.toFixed(0)}ms</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
