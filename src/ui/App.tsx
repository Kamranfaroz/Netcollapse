import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCustomSimConfig,
  createCustomArchitectPreset,
  createEcommerceCheckoutPreset,
  createMessagingAppPreset,
  createPaymentGatewayPreset,
  createReadHeavyCatalogPreset,
  createUniversityPortalPreset,
  SimulationEngine,
  type ActiveFault,
  type Defences,
  type DefencesPatch,
  type MetricSample,
  type NodeConfig,
  type NodeKind,
  type SimConfig,
  type SimEventLogEntry,
  type VisualPacketEvent,
} from '../sim';
import {
  playSimEventSfx,
  playStealerAlertSfx,
  playTierWarningSfx,
  playUiAckSfx,
  setSfxEnabled,
  unlockSfx,
} from './sfx';
import { computeNodeVisualState, computeSystemTier, isNodeUp, type StressTier } from './stress';
import { ChaosPanel } from './components/ChaosPanel';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomCursor } from './components/CustomCursor';
import { DefencePanel } from './components/DefencePanel';
import { IncidentView } from './components/IncidentView';
import { QuizMascotAgent } from './components/QuizMascotAgent';
import { ReplayPanel } from './components/ReplayPanel';
import { SelfTestModal } from './components/SelfTestModal';
import { StageCanvas } from './components/StageCanvas';
import {
  getTeachScenarioLabel,
  getTeachStepsForPreset,
  TeachDock,
  type TeachDemoKind,
} from './components/TeachDock';
import { TelemetryDock } from './components/TelemetryDock';
import { TopBar, type AppMode, type PresetKey } from './components/TopBar';

function buildPreset(key: PresetKey, seed: string): SimConfig {
  if (key === 'payment-gateway') return createPaymentGatewayPreset(seed);
  if (key === 'read-heavy-catalog') return createReadHeavyCatalogPreset(seed);
  if (key === 'messaging-app') return createMessagingAppPreset(seed);
  if (key === 'university-portal') return createUniversityPortalPreset(seed);
  return createEcommerceCheckoutPreset(seed);
}

const CUSTOM_NODE_TEMPLATES: Record<Exclude<NodeKind, 'source' | 'api'>, NodeConfig> = {
  dns: { id: 'dns', kind: 'dns', label: 'DNS', workers: 8, serviceRate: 400, queueCap: 200, timeoutS: 1.0 },
  waf: { id: 'waf', kind: 'waf', label: 'WAF', workers: 8, serviceRate: 300, queueCap: 300, timeoutS: 1.0 },
  encryption: { id: 'tls', kind: 'encryption', label: 'TLS Crypto', workers: 6, serviceRate: 220, queueCap: 160, timeoutS: 1.0 },
  lb: { id: 'lb', kind: 'lb', label: 'LB', workers: 6, serviceRate: 450, queueCap: 250, timeoutS: 1.0 },
  cache: { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 400, queueCap: 150, timeoutS: 0.5 },
  db: { id: 'db', kind: 'db', label: 'DB', workers: 4, serviceRate: 25, queueCap: 40, timeoutS: 1.5 },
  server: { id: 'server', kind: 'server', label: 'App Server', workers: 6, serviceRate: 30, queueCap: 40, timeoutS: 1.8 },
  external: { id: 'external', kind: 'external', label: 'Payment', workers: 6, serviceRate: 20, queueCap: 40, timeoutS: 2.0 },
};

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
  const [activeSeed, setActiveSeed] = useState<string>('winter-2026');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1);
  const [baseRate, setBaseRate] = useState<number>(40);
  const [showBubbles, setShowBubbles] = useState<boolean>(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
  );
  const [sfxOn, setSfxOn] = useState<boolean>(true);
  const [selfTestOpen, setSelfTestOpen] = useState<boolean>(false);
  const [homeIntroKey, setHomeIntroKey] = useState<number>(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [quizChoiceKey, setQuizChoiceKey] = useState<string>('');
  const [quizActive, setQuizActive] = useState<boolean>(false);
  const [incidentInProgress, setIncidentInProgress] = useState<boolean>(false);
  const [customDirty, setCustomDirty] = useState<boolean>(false);
  const [pendingNav, setPendingNav] = useState<
    | { kind: 'mode'; next: AppMode }
    | { kind: 'home' }
    | { kind: 'reset' }
    | null
  >(null);
  const [incidentAttack, setIncidentAttack] = useState<{
    credStuffing: boolean;
    ddos: boolean;
    wafEnabled: boolean;
    hasTls: boolean;
  }>({ credStuffing: false, ddos: false, wafEnabled: false, hasTls: false });
  const [replayAttack, setReplayAttack] = useState<{
    credStuffing: boolean;
    ddos: boolean;
    wafEnabled: boolean;
    hasTls: boolean;
  }>({ credStuffing: false, ddos: false, wafEnabled: false, hasTls: false });
  const [learnStepIdx, setLearnStepIdx] = useState<number>(0);

  const handleIncidentAttackChange = useCallback(
    (next: {
      credStuffing: boolean;
      ddos: boolean;
      wafEnabled: boolean;
      hasTls: boolean;
    }) => {
      setIncidentAttack((prev) =>
        prev.credStuffing === next.credStuffing &&
        prev.ddos === next.ddos &&
        prev.wafEnabled === next.wafEnabled &&
        prev.hasTls === next.hasTls
          ? prev
          : next,
      );
    },
    [],
  );

  const handleReplayAttackChange = useCallback(
    (next: {
      credStuffing: boolean;
      ddos: boolean;
      wafEnabled: boolean;
      hasTls: boolean;
    }) => {
      setReplayAttack((prev) =>
        prev.credStuffing === next.credStuffing &&
        prev.ddos === next.ddos &&
        prev.wafEnabled === next.wafEnabled &&
        prev.hasTls === next.hasTls
          ? prev
          : next,
      );
    },
    [],
  );

  const engineRef = useRef<SimulationEngine>(new SimulationEngine(buildPreset('ecommerce-checkout', 'winter-2026')));
  const pendingPacketsRef = useRef<VisualPacketEvent[]>([]);
  const lastTierRef = useRef<StressTier>('nominal');
  const lastEventSeqRef = useRef<number>(0);
  const faultLogRef = useRef<Array<{
    t: number;
    kind: 'ddos' | 'cred' | 'storm' | 'latency' | 'crash' | 'cache' | 'boost';
    nodeId?: string;
    rate?: number;
    factor?: number;
    durationS?: number;
  }>>([]);
  const faultLogVerRef = useRef(0);
  const initBaseRateRef = useRef(40);

  const [snapshot, setSnapshot] = useState<Snapshot>(() => readSnapshot(engineRef.current));

  const handleOpenSelfTest = useCallback(() => setSelfTestOpen(true), []);
  const handleCloseSelfTest = useCallback(() => setSelfTestOpen(false), []);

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
    (nextPreset: PresetKey = preset, nextSeed: string = seed, forceCustom?: boolean) => {
      const useCustom = forceCustom ?? mode === 'custom';
      const cfg = useCustom ? createCustomArchitectPreset(nextSeed) : buildPreset(nextPreset, nextSeed);
      const engine = new SimulationEngine(cfg);
      engineRef.current = engine;
      pendingPacketsRef.current = [];
      lastTierRef.current = 'nominal';
      lastEventSeqRef.current = 0;
      faultLogRef.current = [];
      faultLogVerRef.current += 1;
      initBaseRateRef.current = cfg.arrivals[0]?.ratePerS ?? 40;
      setSelectedNodeId(null);
      setCustomDirty(false);
      setActiveSeed(nextSeed);
      setBaseRate(cfg.arrivals[0]?.ratePerS ?? 40);
      setSnapshot(readSnapshot(engine));
    },
    [preset, seed, mode],
  );

  const hasUnsavedProgress =
    (mode === 'incident' && incidentInProgress) || (mode === 'custom' && customDirty);
  const hasUnsavedRef = useRef(hasUnsavedProgress);
  hasUnsavedRef.current = hasUnsavedProgress;

  useEffect(() => {
    if (!hasUnsavedProgress) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedProgress]);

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

      if (
        (modeRef.current === 'sandbox' ||
          modeRef.current === 'custom' ||
          modeRef.current === 'learn') &&
        playingRef.current
      ) {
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
      if (
        modeRef.current !== 'sandbox' &&
        modeRef.current !== 'custom' &&
        modeRef.current !== 'learn'
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        unlockSfx();
        setIsPlaying((p) => !p);
      } else if (e.key === '.') {
        engineRef.current.advance(0.5);
        pendingPacketsRef.current.push(...engineRef.current.drainVisualPackets());
        syncNow();
      } else if (e.key.toLowerCase() === 'r') {
        if (hasUnsavedRef.current) {
          setPendingNav({ kind: 'reset' });
        } else {
          resetSimulation();
        }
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

  const applyModeChange = (next: AppMode) => {
    if (next === mode) return;
    setSelectedNodeId(null);
    setMode(next);
    if (next === 'custom' && engineRef.current.config.id !== 'custom-architect') {
      resetSimulation(preset, seed, true);
    } else if (next === 'learn') {
      setLearnStepIdx(0);
      resetSimulation(preset, seed, false);
    } else if (next === 'sandbox') {
      setHomeIntroKey((k) => k + 1);
      if (engineRef.current.config.id === 'custom-architect' || mode === 'learn') {
        resetSimulation(preset, seed, false);
      }
    }
    playUiAckSfx();
  };

  const handleModeChange = (next: AppMode) => {
    if (next === mode) return;
    if (hasUnsavedProgress) {
      setPendingNav({ kind: 'mode', next });
      return;
    }
    applyModeChange(next);
  };

  const applyGoHome = () => {
    setSelectedNodeId(null);
    if (mode !== 'sandbox') {
      setHomeIntroKey((k) => k + 1);
    }
    if (mode === 'custom' || engineRef.current.config.id === 'custom-architect') {
      resetSimulation(preset, seed, false);
    }
    setMode('sandbox');
    playUiAckSfx();
  };

  const handleGoHome = () => {
    if (hasUnsavedProgress) {
      setPendingNav({ kind: 'home' });
      return;
    }
    applyGoHome();
  };

  const handleRunTeachDemo = (kind: TeachDemoKind) => {
    const eng = engineRef.current;
    if (kind === 'bots') {
      eng.injectDdos(200, 10);
      playSimEventSfx('chaos');
    } else if (kind === 'stealer') {
      eng.injectCredentialStuffing(180, 10, nodeIds.has('tls') ? 'tls' : undefined);
      playStealerAlertSfx();
    } else if (kind === 'cache') {
      eng.injectCacheExpire();
      if (nodeIds.has('db')) eng.injectLatencySpike('db', 5, 6);
      playSimEventSfx('cache-expire');
    } else if (kind === 'slow-db') {
      if (nodeIds.has('db')) eng.injectLatencySpike('db', 12, 8);
      playSimEventSfx('chaos');
    } else if (kind === 'slow-ext') {
      if (nodeIds.has('external')) eng.injectLatencySpike('external', 12, 8);
      playSimEventSfx('chaos');
    } else if (kind === 'scale') {
      eng.scaleApiNodesImmediate(4);
      playSimEventSfx('scale-up');
    }
    syncNow();
  };

  const handlePresetChange = (next: PresetKey) => {
    setPreset(next);
    if (mode === 'learn') setLearnStepIdx(0);
    resetSimulation(next, seed, false);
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

  const rebuildCustomTopology = useCallback(
    (nextNodes: NodeConfig[], nextDefences: Defences, removedId?: string) => {
      const cfg = buildCustomSimConfig(nextNodes, seed, baseRate, nextDefences);
      const engine = new SimulationEngine(cfg);
      engineRef.current = engine;
      pendingPacketsRef.current = [];
      lastTierRef.current = 'nominal';
      lastEventSeqRef.current = 0;
      if (removedId && selectedNodeId === removedId) {
        setSelectedNodeId(null);
      }
      setCustomDirty(true);
      setActiveSeed(seed);
      playUiAckSfx();
      setSnapshot(readSnapshot(engine));
    },
    [seed, baseRate, selectedNodeId],
  );

  const readCurrentNodeConfigs = useCallback((): NodeConfig[] => {
    const engine = engineRef.current;
    const latestNodes = engine.getLatestSample().nodes;
    const out: NodeConfig[] = [];
    for (const n of latestNodes) {
      if (n.status === 'draining') continue;
      try {
        out.push(engine.getNodeConfig(n.id));
      } catch {
        // Node may have just drained away between snapshots.
      }
    }
    return out;
  }, []);

  const handleToggleCustomNode = useCallback(
    (kind: Exclude<NodeKind, 'source' | 'api'>) => {
      if (mode !== 'custom') return;
      const current = readCurrentNodeConfigs();
      const defences = engineRef.current.getDefences();
      const existing = current.find((n) => n.kind === kind);
      if (existing) {
        const nextNodes = current.filter((n) => n.id !== existing.id);
        rebuildCustomTopology(nextNodes, defences, existing.id);
      } else {
        const template = CUSTOM_NODE_TEMPLATES[kind];
        const nextNodes = [...current, { ...template }];
        const nextBreakers = [...(defences.circuitBreakers ?? [])];
        if (
          (kind === 'db' || kind === 'external' || kind === 'server') &&
          !nextBreakers.some((cb) => cb.targetNodeId === template.id)
        ) {
          nextBreakers.push({
            enabled: false,
            targetNodeId: template.id,
            windowS: 5,
            errorRate: 0.4,
            minRequests: kind === 'db' ? 10 : 8,
            openS: 6,
            probes: 3,
          });
        }
        rebuildCustomTopology(nextNodes, { ...defences, circuitBreakers: nextBreakers });
      }
    },
    [mode, readCurrentNodeConfigs, rebuildCustomTopology],
  );

  const handleAddApiNode = useCallback(() => {
    if (mode !== 'custom') return;
    const current = readCurrentNodeConfigs();
    const apis = current.filter((n) => n.kind === 'api');
    if (apis.length >= 6) return;
    let idx = 1;
    const existingIds = new Set(current.map((n) => n.id));
    while (existingIds.has(`api-${idx}`)) idx += 1;
    const template = apis[0];
    const nextApi: NodeConfig = {
      id: `api-${idx}`,
      kind: 'api',
      label: `API-${idx}`,
      workers: template?.workers ?? 4,
      serviceRate: template?.serviceRate ?? 50,
      queueCap: template?.queueCap ?? 40,
      timeoutS: template?.timeoutS ?? 1.5,
      ...(template?.failRate !== undefined ? { failRate: template.failRate } : {}),
    };
    rebuildCustomTopology([...current, nextApi], engineRef.current.getDefences());
  }, [mode, readCurrentNodeConfigs, rebuildCustomTopology]);

  const handleRemoveCustomNode = useCallback(
    (nodeId: string) => {
      if (mode !== 'custom') return;
      const current = readCurrentNodeConfigs();
      const target = current.find((n) => n.id === nodeId);
      if (!target) return;
      const apiCountNow = current.filter((n) => n.kind === 'api').length;
      if (target.kind === 'api' && apiCountNow <= 1) return;
      const nextNodes = current.filter((n) => n.id !== nodeId);
      rebuildCustomTopology(nextNodes, engineRef.current.getDefences(), nodeId);
    },
    [mode, readCurrentNodeConfigs, rebuildCustomTopology],
  );

  const handleUpdateNodeConfig = useCallback(
    (
      nodeId: string,
      patch: Partial<Pick<NodeConfig, 'workers' | 'serviceRate' | 'queueCap' | 'timeoutS' | 'failRate'>>,
    ) => {
      try {
        engineRef.current.updateNodeConfig(nodeId, patch);
        if (mode === 'custom') setCustomDirty(true);
        syncNow();
      } catch {
        // Ignore transient updates targeting a node that just drained.
      }
    },
    [syncNow],
  );

  const handleGetNodeConfig = useCallback((nodeId: string): NodeConfig | undefined => {
    try {
      return engineRef.current.getNodeConfig(nodeId);
    } catch {
      return undefined;
    }
  }, []);

  const nodeIds = new Set(snapshot.latest.nodes.map((n) => n.id));
  const apiCount = snapshot.latest.nodes.filter((n) => n.kind === 'api').length;
  const baselineP95Ms = engineRef.current.config.baselineP95Ms ?? 120;

  const isLiveMode = mode === 'sandbox' || mode === 'custom' || mode === 'learn';
  const activeStagePresetId = mode === 'custom' ? 'custom-architect' : preset;
  const teachSteps = useMemo(() => getTeachStepsForPreset(preset), [preset]);
  const teachScenarioLabel = useMemo(() => getTeachScenarioLabel(preset), [preset]);
  const activeTeachStep = teachSteps[learnStepIdx] ?? teachSteps[0]!;
  const hasDdos = snapshot.faults.some((f) => f.kind === 'ddos');
  const stealerFault = snapshot.faults.find((f) => f.kind === 'cred-stuffing');
  const hasCredStuffing = Boolean(stealerFault);
  const stealerTargetId = stealerFault?.nodeId ?? null;
  const wafNode = snapshot.latest.nodes.find((n) => n.kind === 'waf');
  const tlsNode = snapshot.latest.nodes.find((n) => n.kind === 'encryption');
  const wafUp = isNodeUp(wafNode);
  const tlsUp = isNodeUp(tlsNode);
  const wafConfigEnabled = Boolean(snapshot.defences.waf?.enabled);
  const wafEffective = wafUp && wafConfigEnabled;
  const mascotCredStuffing =
    mode === 'incident'
      ? incidentAttack.credStuffing
      : mode === 'replay'
        ? replayAttack.credStuffing
        : hasCredStuffing;
  const mascotDdos =
    mode === 'incident'
      ? incidentAttack.ddos
      : mode === 'replay'
        ? replayAttack.ddos
        : hasDdos;
  const mascotWafEnabled =
    mode === 'incident'
      ? incidentAttack.wafEnabled
      : mode === 'replay'
        ? replayAttack.wafEnabled
        : wafEffective;
  const mascotHasTls =
    mode === 'incident'
      ? incidentAttack.hasTls
      : mode === 'replay'
        ? replayAttack.hasTls
        : tlsUp;
  const systemTier = computeSystemTier(snapshot.latest.nodes, baselineP95Ms);

  // Pick the highest-priority stressed/crashed node for live mascot reactions.
  let hotNode: {
    id: string;
    label: string;
    kind: NodeKind;
    tier: StressTier;
    status: string;
  } | null = null;
  let hotRank = 0;
  for (const n of snapshot.latest.nodes) {
    const v = computeNodeVisualState(n, baselineP95Ms);
    const rank =
      n.status === 'crashed' ? 3 : v.tier === 'critical' ? 2 : v.tier === 'elevated' ? 1 : 0;
    if (rank > hotRank) {
      hotRank = rank;
      hotNode = { id: n.id, label: n.label, kind: n.kind, tier: v.tier, status: n.status };
    }
  }

  const hasAnyDefenceOn =
    Boolean(snapshot.defences.rateLimiter?.enabled) ||
    Boolean(snapshot.defences.waf?.enabled) ||
    Boolean(snapshot.defences.autoScaler?.enabled) ||
    Boolean(snapshot.defences.cacheCoalescing) ||
    Boolean(snapshot.defences.circuitBreakers?.some((c) => c.enabled)) ||
    snapshot.defences.retry.policy === 'backoff';

  const sampleCount = snapshot.history.length;
  // Deterministic ghost baseline: replays the same seed & injected faults with defences off (Sandbox only).
  const ghostHistory = useMemo<readonly MetricSample[] | undefined>(() => {
    const sampleTimeS = snapshot.history[sampleCount - 1]?.timeS ?? 0;
    if (mode !== 'sandbox' || !hasAnyDefenceOn || faultLogRef.current.length === 0) return undefined;
    if (sampleTimeS < 1 || sampleTimeS > 120) return undefined;
    const baseCfg = buildPreset(preset, activeSeed);
    baseCfg.arrivals = [{ startS: 0, ratePerS: initBaseRateRef.current }];
    baseCfg.defences = {
      rateLimiter: baseCfg.defences.rateLimiter ? { ...baseCfg.defences.rateLimiter, enabled: false } : undefined,
      waf: baseCfg.defences.waf ? { ...baseCfg.defences.waf, enabled: false } : undefined,
      autoScaler: baseCfg.defences.autoScaler ? { ...baseCfg.defences.autoScaler, enabled: false } : undefined,
      cacheCoalescing: false,
      circuitBreakers: baseCfg.defences.circuitBreakers?.map((c) => ({ ...c, enabled: false })),
      retry: { ...baseCfg.defences.retry, policy: 'none' },
    };
    const ghostEng = new SimulationEngine(baseCfg);
    const ordered = [...faultLogRef.current].sort((a, b) => a.t - b.t);
    for (const ev of ordered) {
      if (ev.t > sampleTimeS) break;
      ghostEng.runUntil(ev.t);
      if (ev.kind === 'ddos') ghostEng.injectDdos(ev.rate ?? 250, ev.durationS ?? 12);
      else if (ev.kind === 'cred') ghostEng.injectCredentialStuffing(ev.rate ?? 180, ev.durationS ?? 12, ev.nodeId);
      else if (ev.kind === 'storm') ghostEng.injectRetryStorm(ev.durationS ?? 15, ev.nodeId, ev.factor ?? 25);
      else if (ev.kind === 'latency' && ev.nodeId) ghostEng.injectLatencySpike(ev.nodeId, ev.factor ?? 10, ev.durationS ?? 12);
      else if (ev.kind === 'crash' && ev.nodeId) ghostEng.injectNodeCrash(ev.nodeId, ev.durationS ?? 10);
      else if (ev.kind === 'cache') ghostEng.injectCacheExpire();
      else if (ev.kind === 'boost' && ev.nodeId) ghostEng.boostNode(ev.nodeId, ev.factor ?? 2, ev.durationS ?? 12);
    }
    ghostEng.runUntil(sampleTimeS);
    return ghostEng.getHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, preset, activeSeed, hasAnyDefenceOn, sampleCount, faultLogVerRef.current]);

  return (
    <div
      className="app-shell"
      style={isLiveMode ? undefined : { gridTemplateRows: '48px minmax(0, 1fr)' }}
    >
      <TopBar
        mode={mode}
        onModeChange={handleModeChange}
        onGoHome={handleGoHome}
        homeIntroKey={homeIntroKey}
        preset={preset}
        onPresetChange={handlePresetChange}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onStep={handleStep}
        speed={speed}
        onSpeedChange={setSpeed}
        seed={seed}
        seedDirty={isLiveMode && mode !== 'learn' && seed !== activeSeed}
        onSeedChange={setSeed}
        onReset={() => resetSimulation()}
        simTimeS={snapshot.timeS}
        showBubbles={showBubbles}
        onToggleBubbles={() => setShowBubbles((b) => !b)}
        reducedMotion={reducedMotion}
        onToggleMotion={() => setReducedMotion((m) => !m)}
        sfxOn={sfxOn}
        onToggleSfx={() => setSfxOn((s) => !s)}
        onOpenSelfTest={handleOpenSelfTest}
        conservationDelta={snapshot.latest.conservationDelta}
      />

      <main className="workspace">
        {isLiveMode ? (
          <>
            <ChaosPanel
              baseRate={baseRate}
              onBaseRateChange={handleBaseRateChange}
              simTimeS={snapshot.timeS}
              isPlaying={isPlaying}
              activeFaults={snapshot.faults}
              customMode={mode === 'custom'}
              hasDns={nodeIds.has('dns')}
              hasWaf={nodeIds.has('waf')}
              hasTls={nodeIds.has('tls')}
              hasLb={nodeIds.has('lb')}
              apiCount={apiCount}
              hasCache={nodeIds.has('cache')}
              hasDb={nodeIds.has('db')}
              hasServer={nodeIds.has('server')}
              hasExternal={nodeIds.has('external')}
              hasWafOn={wafConfigEnabled}
              hasWafUp={wafUp}
              hasTlsUp={tlsUp}
              hasRlOn={Boolean(snapshot.defences.rateLimiter?.enabled)}
              onToggleNode={handleToggleCustomNode}
              onAddApiNode={handleAddApiNode}
              onInjectDdos={() => {
                if (!playingRef.current) return;
                faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'ddos', rate: 250, durationS: 12 });
                faultLogVerRef.current += 1;
                engineRef.current.injectDdos(250, 12);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onInjectCredStuffing={(targetNodeId) => {
                if (!playingRef.current) return;
                faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'cred', rate: 180, durationS: 12, nodeId: targetNodeId });
                faultLogVerRef.current += 1;
                engineRef.current.injectCredentialStuffing(180, 12, targetNodeId);
                playStealerAlertSfx();
                syncNow();
              }}
              onInjectRetryStorm={() => {
                if (!playingRef.current) return;
                const eng = engineRef.current;
                const target = nodeIds.has('db') ? 'db' : nodeIds.has('external') ? 'external' : undefined;
                faultLogRef.current.push({ t: eng.getTimeS(), kind: 'storm', nodeId: target, factor: 25, durationS: 15 });
                if (nodeIds.has('cache')) faultLogRef.current.push({ t: eng.getTimeS(), kind: 'cache' });
                faultLogVerRef.current += 1;
                eng.injectRetryStorm(15, target, 25);
                if (nodeIds.has('cache')) eng.injectCacheExpire();
                playSimEventSfx('chaos');
                syncNow();
              }}
              onInjectLatencySpike={(nodeId, factor) => {
                if (!playingRef.current) return;
                faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'latency', nodeId, factor, durationS: 12 });
                faultLogVerRef.current += 1;
                engineRef.current.injectLatencySpike(nodeId, factor, 12);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onInjectCrashApi={() => {
                if (!playingRef.current) return;
                const nodes = snapshot.latest.nodes;
                const healthyApi =
                  nodes.find((n) => n.kind === 'api' && n.status === 'ok') ??
                  nodes.find((n) => n.kind === 'api');
                if (healthyApi) {
                  faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'crash', nodeId: healthyApi.id, durationS: 10 });
                  faultLogVerRef.current += 1;
                  engineRef.current.injectNodeCrash(healthyApi.id, 10);
                  playSimEventSfx('chaos');
                  syncNow();
                }
              }}
              onInjectCacheExpire={() => {
                if (!playingRef.current) return;
                faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'cache' });
                if (nodeIds.has('db')) {
                  faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'latency', nodeId: 'db', factor: 6, durationS: 4 });
                }
                faultLogVerRef.current += 1;
                engineRef.current.injectCacheExpire();
                if (nodeIds.has('db')) engineRef.current.injectLatencySpike('db', 6, 4);
                playSimEventSfx('cache-expire');
                syncNow();
              }}
              onClearAllFaults={() => {
                faultLogRef.current = [];
                faultLogVerRef.current += 1;
                engineRef.current.clearAllFaults();
                playUiAckSfx();
                syncNow();
              }}
            />

            <StageCanvas
              presetId={activeStagePresetId}
              sample={snapshot.latest}
              baselineP95Ms={baselineP95Ms}
              showBubbles={showBubbles}
              reducedMotion={reducedMotion}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
              onSlowNode={(id) => {
                if (!playingRef.current) return;
                faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'latency', nodeId: id, factor: 6, durationS: 10 });
                faultLogVerRef.current += 1;
                engineRef.current.injectLatencySpike(id, 6, 10);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onCrashNode={(id) => {
                if (!playingRef.current) return;
                faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'crash', nodeId: id, durationS: 8 });
                faultLogVerRef.current += 1;
                engineRef.current.injectNodeCrash(id, 8);
                playSimEventSfx('chaos');
                syncNow();
              }}
              onFastNode={(id) => {
                if (!playingRef.current) return;
                faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'boost', nodeId: id, factor: 2, durationS: 12 });
                faultLogVerRef.current += 1;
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
              customMode={mode === 'custom'}
              getNodeConfig={handleGetNodeConfig}
              onUpdateNodeConfig={handleUpdateNodeConfig}
              onRemoveNode={handleRemoveCustomNode}
              rateLimiterEnabled={Boolean(snapshot.defences.rateLimiter?.enabled)}
              cacheCoalescing={Boolean(snapshot.defences.cacheCoalescing)}
              highlightNodeId={mode === 'learn' ? activeTeachStep.nodeId : null}
              credStuffingActive={hasCredStuffing}
              stealerTargetId={stealerTargetId}
              ddosActive={hasDdos}
              wafEnabled={wafConfigEnabled}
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
          <IncidentView
            showBubbles={showBubbles}
            reducedMotion={reducedMotion}
            seed={seed}
            onQuizChoiceChange={setQuizChoiceKey}
            onQuizActiveChange={setQuizActive}
            onInProgressChange={setIncidentInProgress}
            onAttackStateChange={handleIncidentAttackChange}
          />
        ) : (
          <ReplayPanel
            showBubbles={showBubbles}
            reducedMotion={reducedMotion}
            onAttackStateChange={handleReplayAttackChange}
          />
        )}
      </main>

      {mode === 'learn' ? (
        <TeachDock
          steps={teachSteps}
          scenarioLabel={teachScenarioLabel}
          stepIdx={learnStepIdx}
          onPrev={() => setLearnStepIdx((i) => Math.max(0, i - 1))}
          onNext={() => setLearnStepIdx((i) => Math.min(teachSteps.length - 1, i + 1))}
          onSelectStep={setLearnStepIdx}
          onRunDemo={handleRunTeachDemo}
          onFinishToSandbox={() => handleModeChange('sandbox')}
        />
      ) : isLiveMode ? (
        <TelemetryDock
          history={snapshot.history}
          ghostHistory={ghostHistory}
          latest={snapshot.latest}
          events={snapshot.events}
        />
      ) : null}

      <QuizMascotAgent
        mode={mode}
        preset={preset}
        systemTier={systemTier}
        hotNode={hotNode}
        selectedNodeId={selectedNodeId}
        quizActive={quizActive}
        quizChoiceKey={quizChoiceKey}
        teachTargetNodeId={mode === 'learn' ? activeTeachStep.nodeId : null}
        teachLine={mode === 'learn' ? activeTeachStep.mascotLine : undefined}
        hasCredStuffing={mascotCredStuffing}
        hasDdos={mascotDdos}
        wafEnabled={mascotWafEnabled}
        hasTls={mascotHasTls}
        canBoom={isLiveMode}
        simPaused={isLiveMode && !isPlaying}
        onBoomNode={(nodeId) => {
          if (!playingRef.current) return;
          try {
            faultLogRef.current.push({ t: engineRef.current.getTimeS(), kind: 'crash', nodeId, durationS: 10 });
            faultLogVerRef.current += 1;
            engineRef.current.injectNodeCrash(nodeId, 10);
            syncNow();
          } catch {
            // Node may have drained or reset between launch and impact.
          }
        }}
        reducedMotion={reducedMotion}
      />
      <CustomCursor reducedMotion={reducedMotion} />
      {selfTestOpen && <SelfTestModal seed={activeSeed} onClose={handleCloseSelfTest} />}
      {pendingNav && (
        <ConfirmDialog
          title={mode === 'incident' ? 'Leave active incident quiz?' : 'Reset Custom Architect?'}
          message={
            mode === 'incident'
              ? 'Your current incident run and quiz progress will be lost if you leave now.'
              : 'Leaving or resetting will discard your custom node layout and configuration.'
          }
          confirmLabel={
            pendingNav.kind === 'reset'
              ? 'Reset Anyway'
              : mode === 'incident'
                ? 'Leave Quiz'
                : 'Leave & Reset'
          }
          onCancel={() => setPendingNav(null)}
          onConfirm={() => {
            const act = pendingNav;
            setPendingNav(null);
            if (act.kind === 'mode') applyModeChange(act.next);
            else if (act.kind === 'home') applyGoHome();
            else resetSimulation();
          }}
        />
      )}
    </div>
  );
}
