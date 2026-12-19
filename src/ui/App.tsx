import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createEcommerceCheckoutPreset,
  createPaymentGatewayPreset,
  createReadHeavyCatalogPreset,
  SimulationEngine,
  type ActiveFault,
  type Defences,
  type DefencesPatch,
  type MetricSample,
  type SimConfig,
  type SimEventLogEntry,
  type VisualPacketEvent,
} from '../sim';
import {
  playSimEventSfx,
  playTierWarningSfx,
  playUiAckSfx,
  setSfxEnabled,
  unlockSfx,
} from './sfx';
import { computeSystemTier, type StressTier } from './stress';
import { ChaosPanel } from './components/ChaosPanel';
import { DefencePanel } from './components/DefencePanel';
import { IncidentView } from './components/IncidentView';
import { ReplayPanel } from './components/ReplayPanel';
import { StageCanvas } from './components/StageCanvas';
import { TelemetryDock } from './components/TelemetryDock';
import { TopBar, type AppMode, type PresetKey } from './components/TopBar';

function buildPreset(key: PresetKey, seed: string): SimConfig {
  if (key === 'payment-gateway') return createPaymentGatewayPreset(seed);
  if (key === 'read-heavy-catalog') return createReadHeavyCatalogPreset(seed);
  return createEcommerceCheckoutPreset(seed);
}

interface Snapshot {
  timeS: number;
  latest: MetricSample;
  history: readonly MetricSample[];
  events: readonly SimEventLogEntry[];
  faults: ActiveFault[];
  defences: Defences;
}

function readSnapshot(engine: SimulationEngine): Snapshot {
  return {
    timeS: engine.getTimeS(),
    latest: engine.getLatestSample(),
    history: [...engine.getHistory()],
    events: [...engine.getEventLog()],
    faults: engine.getActiveFaults(),
    defences: engine.getDefences(),
  };
}

export function App() {
  const [mode, setMode] = useState<AppMode>('sandbox');
  const [preset, setPreset] = useState<PresetKey>('ecommerce-checkout');
  const [seed, setSeed] = useState<string>('winter-2026');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1);
  const [baseRate, setBaseRate] = useState<number>(40);
  const [showBubbles, setShowBubbles] = useState<boolean>(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
  );
  const [sfxOn, setSfxOn] = useState<boolean>(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const engineRef = useRef<SimulationEngine>(new SimulationEngine(buildPreset('ecommerce-checkout', 'winter-2026')));
  const pendingPacketsRef = useRef<VisualPacketEvent[]>([]);
  const lastTierRef = useRef<StressTier>('nominal');
  const lastEventSeqRef = useRef<number>(0);

  const [snapshot, setSnapshot] = useState<Snapshot>(() => readSnapshot(engineRef.current));

  const syncNow = useCallback(() => {
    const engine = engineRef.current;
    const snap = readSnapshot(engine);
    const baseline = engine.config.baselineP95Ms ?? 120;
    const nextTier = computeSystemTier(snap.latest.nodes, baseline);

    if (nextTier !== lastTierRef.current) {
      lastTierRef.current = nextTier;
      playTierWarningSfx(nextTier);
    }

    // Play subtle cue for newly emitted breaker/scaler/cache events
    const newest = snap.events[snap.events.length - 1];
    if (newest && newest.seq > lastEventSeqRef.current) {
      lastEventSeqRef.current = newest.seq;
      if (newest.category === 'breaker' && newest.severity === 'critical') {
        playSimEventSfx('breaker-trip');
      } else if (newest.category === 'scaler' && newest.message.includes('booting')) {
        playSimEventSfx('scale-up');
      }
    }

    setSnapshot(snap);
  }, []);

  const resetSimulation = useCallback(
    (nextPreset: PresetKey = preset, nextSeed: string = seed) => {
      const cfg = buildPreset(nextPreset, nextSeed);
      const engine = new SimulationEngine(cfg);
      engineRef.current = engine;
      pendingPacketsRef.current = [];
      lastTierRef.current = 'nominal';
      lastEventSeqRef.current = 0;
      setSelectedNodeId(null);
      setBaseRate(cfg.arrivals[0]?.ratePerS ?? 40);
      setSnapshot(readSnapshot(engine));
    },
    [preset, seed],
  );

  // Fixed-timestep rAF driver clamped to <= 0.1s (safe on background tabs)
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudTimer = 0;

    const loop = (ts: number) => {
      const rawDt = Math.max(0, (ts - lastTs) / 1000);
      lastTs = ts;
      const clampedDt = Math.min(0.1, rawDt);

      if (modeRef.current === 'sandbox' && playingRef.current) {
        const engine = engineRef.current;
        engine.advance(clampedDt * speedRef.current);
        const drained = engine.drainVisualPackets();
        if (drained.length > 0) {
          pendingPacketsRef.current.push(...drained);
        }
        hudTimer += clampedDt;
        if (hudTimer >= 0.066) {
          hudTimer = 0;
          syncNow();
        }
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [syncNow]);

  useEffect(() => {
    document.body.classList.toggle('reduced-motion', reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    setSfxEnabled(sfxOn);
  }, [sfxOn]);

  // Keyboard shortcuts (instant, no animation)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (modeRef.current !== 'sandbox') return;
      if (e.code === 'Space') {
        e.preventDefault();
        unlockSfx();
        setIsPlaying((p) => !p);
      } else if (e.key === '.') {
        engineRef.current.advance(0.5);
        pendingPacketsRef.current.push(...engineRef.current.drainVisualPackets());
        syncNow();
      } else if (e.key.toLowerCase() === 'r') {
        resetSimulation();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [syncNow, resetSimulation]);

  const handleStep = () => {
    engineRef.current.advance(0.5);
    pendingPacketsRef.current.push(...engineRef.current.drainVisualPackets());
    syncNow();
  };

  const handlePresetChange = (next: PresetKey) => {
    setPreset(next);
    resetSimulation(next, seed);
    playUiAckSfx();
  };

  const handleBaseRateChange = (rate: number) => {
    setBaseRate(rate);
    engineRef.current.setBaseArrivalRate(rate);
    syncNow();
  };

  const handlePatchDefences = (patch: DefencesPatch) => {
    engineRef.current.updateDefences(patch);
    playUiAckSfx();
    syncNow();
  };

  const nodeIds = new Set(snapshot.latest.nodes.map((n) => n.id));
  const baselineP95Ms = engineRef.current.config.baselineP95Ms ?? 120;

  return (
    <div
      className="app-shell"
      style={mode === 'sandbox' ? undefined : { gridTemplateRows: '48px minmax(0, 1fr)' }}
    >
      <TopBar
        mode={mode}
        onModeChange={setMode}
        preset={preset}
        onPresetChange={handlePresetChange}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onStep={handleStep}
        speed={speed}
        onSpeedChange={setSpeed}
        seed={seed}
        onSeedChange={setSeed}
        onReset={() => resetSimulation()}
        simTimeS={snapshot.timeS}
        showBubbles={showBubbles}
        onToggleBubbles={() => setShowBubbles((b) => !b)}
        reducedMotion={reducedMotion}
        onToggleMotion={() => setReducedMotion((m) => !m)}
        sfxOn={sfxOn}
        onToggleSfx={() => setSfxOn((s) => !s)}
        conservationDelta={snapshot.latest.conservationDelta}
      />

      <main className="workspace">
        {mode === 'sandbox' ? (
          <>
            <ChaosPanel
              baseRate={baseRate}
              onBaseRateChange={handleBaseRateChange}
              simTimeS={snapshot.timeS}
              activeFaults={snapshot.faults}
              hasCache={nodeIds.has('cache')}
              hasDb={nodeIds.has('db')}
              hasExternal={nodeIds.has('external')}
              onInjectDdos={() => {
                engineRef.current.injectDdos(250, 12);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onInjectRetryStorm={() => {
                const eng = engineRef.current;
                const target = nodeIds.has('db') ? 'db' : nodeIds.has('external') ? 'external' : undefined;
                eng.injectRetryStorm(15, target, 25);
                if (nodeIds.has('cache')) eng.injectCacheExpire();
                playSimEventSfx('chaos');
                syncNow();
              }}
              onInjectLatencySpike={(nodeId, factor) => {
                engineRef.current.injectLatencySpike(nodeId, factor, 12);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onInjectCrashApi={() => {
                const nodes = snapshot.latest.nodes;
                const healthyApi =
                  nodes.find((n) => n.kind === 'api' && n.status === 'ok') ??
                  nodes.find((n) => n.kind === 'api');
                if (healthyApi) {
                  engineRef.current.injectNodeCrash(healthyApi.id, 10);
                  playSimEventSfx('chaos');
                  syncNow();
                }
              }}
              onInjectCacheExpire={() => {
                engineRef.current.injectCacheExpire();
                if (nodeIds.has('db')) engineRef.current.injectLatencySpike('db', 6, 4);
                playSimEventSfx('cache-expire');
                syncNow();
              }}
              onClearAllFaults={() => {
                engineRef.current.clearAllFaults();
                playUiAckSfx();
                syncNow();
              }}
            />

            <StageCanvas
              presetId={preset}
              sample={snapshot.latest}
              baselineP95Ms={baselineP95Ms}
              showBubbles={showBubbles}
              reducedMotion={reducedMotion}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
              onSlowNode={(id) => {
                engineRef.current.injectLatencySpike(id, 6, 10);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onCrashNode={(id) => {
                engineRef.current.injectNodeCrash(id, 8);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onFastNode={(id) => {
                engineRef.current.boostNode(id, 2, 12);
                playSimEventSfx('scale-up');
                syncNow();
              }}
              onFixNode={(id) => {
                engineRef.current.fixNode(id);
                playUiAckSfx();
                syncNow();
              }}
              allowControls
              rateLimiterEnabled={Boolean(snapshot.defences.rateLimiter?.enabled)}
              cacheCoalescing={Boolean(snapshot.defences.cacheCoalescing)}
              pendingPacketsRef={pendingPacketsRef}
              isPlaying={isPlaying}
            />

            <DefencePanel
              defences={snapshot.defences}
              hasWaf={nodeIds.has('waf')}
              hasCache={nodeIds.has('cache')}
              hasDb={nodeIds.has('db')}
              hasExternal={nodeIds.has('external')}
              onPatch={handlePatchDefences}
            />
          </>
        ) : mode === 'incident' ? (
          <IncidentView showBubbles={showBubbles} reducedMotion={reducedMotion} seed={seed} />
        ) : (
          <ReplayPanel showBubbles={showBubbles} reducedMotion={reducedMotion} />
        )}
      </main>

      {mode === 'sandbox' && (
        <TelemetryDock history={snapshot.history} latest={snapshot.latest} events={snapshot.events} />
      )}
    </div>
  );
}
