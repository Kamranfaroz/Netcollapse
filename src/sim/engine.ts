import { AutoScaler, CircuitBreaker, TokenBucket } from './defences';
import { MinHeap } from './heap';
import { SeededRng, SimConfigError } from './prng';
import type {
  ActiveFault,
  AnalyticalStats,
  AutoScalerConfig,
  CircuitBreakerConfig,
  Defences,
  DefencesPatch,
  MetricSample,
  NodeConfig,
  NodeMetricsSnapshot,
  NodeRuntimeStatus,
  RequestOutcome,
  RetryConfig,
  SimConfig,
  SimEventCategory,
  SimEventLogEntry,
  VisualPacketEvent,
} from './types';
import { assertPositiveArg, validateDefences, validateNodeConfig, validateSimConfig } from './validate';

interface SimEvent {
  timeS: number;
  seq: number;
  run: () => void;
}

interface UserRequest {
  id: number;
  arrivalTimeS: number;
  malicious: boolean;
  settled: boolean;
  attempts: number;
}

interface AttemptContext {
  id: number;
  req: UserRequest;
  attemptIndex: number;
  startTimeS: number;
  settled: boolean;
  /** True once a timeout or crash aborted the attempt at the API tier. */
  aborted: boolean;
  apiNodeId?: string;
  apiHoldingWorker: boolean;
  apiStage: 'queued' | 'cpu' | 'downstream' | 'done';
  onTimeoutCancel?: () => void;
}

interface QueueEntry {
  enqueuedAtS: number;
  start: () => void;
  isCancelled: () => boolean;
  onQueueDrop?: () => void;
}

interface NodeRuntime {
  config: NodeConfig;
  status: NodeRuntimeStatus;
  busy: number;
  queue: QueueEntry[];
  dropped503: number;
  completed: number;
  errors: number;
  latencyFactor: number;
  /** Rolling node-local latency samples (ms) for stress & inspector readouts. */
  recentLatencies: Array<{ timeS: number; ms: number }>;
  latencyHead: number;
  recentOutcomes: Array<{ timeS: number; ok: boolean }>;
  outcomeHead: number;
  saturatedFlag: boolean;
  /** Dynamic API nodes spawned by autoscaler start true. */
  dynamic: boolean;
  /** Current crash generation so overlapping crash timers restore cleanly. */
  crashCount: number;
  /** Active latency multipliers keyed by fault id. */
  latencyMultipliers: Map<number, number>;
}

interface CoalescedWaiter {
  cancelled: boolean;
  resolveOk: () => void;
  resolveFail: (outcome: RequestOutcome) => void;
}

interface WindowLatencySample {
  timeS: number;
  ms: number;
}

interface WindowOutcomeSample {
  timeS: number;
  ok: boolean;
}

const MAX_EVENT_LOG = 400;
const MAX_VISUAL_PACKETS = 600;
const DEFAULT_SAMPLE_INTERVAL_S = 0.5;
const DEFAULT_LATENCY_WINDOW_S = 5.0;
const DEFAULT_MAX_HISTORY = 240;
const DEFAULT_REVENUE_PER_REQ = 12;

export class SimulationEngine {
  public readonly config: SimConfig;
  private readonly rng: SeededRng;
  private readonly heap = new MinHeap<SimEvent>((a, b) =>
    a.timeS !== b.timeS ? a.timeS - b.timeS : a.seq - b.seq,
  );
  private nextSeq = 1;
  private nextReqId = 1;
  private nextAttemptId = 1;
  private nextFaultId = 1;
  private nextDynamicApiIdx = 1;
  private nowS = 0;

  private readonly nodes = new Map<string, NodeRuntime>();
  private apiNodeIds: string[] = [];
  private lbRoundRobin = 0;

  // Defences
  private defences: Defences;
  private tokenBucket?: TokenBucket;
  private readonly breakers = new Map<string, CircuitBreaker>();
  private autoScaler?: AutoScaler;

  // Arrival state (generation counters lazily invalidate stale Poisson timers)
  private baseLegitRatePerS = 0;
  private baseMaliciousRatePerS = 0;
  private legitArrivalGen = 0;
  private maliciousArrivalGen = 0;
  private ddosExtraRates = new Map<number, number>();
  private readonly activeFaults = new Map<number, ActiveFault>();
  private savedRetryBeforeStorm?: { faultId: number; retry: RetryConfig };

  // Hot-key cache state
  private cacheTtlS = 15;
  private cacheHotKeyHitRate = 0.85;
  private cacheExpiresAtS = 15;
  private cacheFillInFlight = false;
  private coalescedWaiters: CoalescedWaiter[] = [];

  // Conservation counters (user requests)
  private arrivalsTotal = 0;
  private legitArrivalsTotal = 0;
  private maliciousArrivalsTotal = 0;
  private succeededTotal = 0;
  private failedTotal = 0;
  private droppedTotal = 0;
  private rateLimitedTotal = 0;
  private blockedTotal = 0;
  private timeoutTotal = 0;
  private serverErrorTotal = 0;
  private inFlight = 0;

  // Secondary counters
  private totalAttempts = 0;
  private dbQueriesTotal = 0;
  private cacheHitsTotal = 0;
  private cacheMissesTotal = 0;
  private cacheCoalescedTotal = 0;
  private revenueLoss = 0;
  private frustration = 0;

  // Delta counters for per-sample RPS
  private lastSampleTimeS = 0;
  private lastSampleArrivals = 0;
  private lastSampleSucceeded = 0;
  private lastSampleErrors = 0;

  // Rolling global latency & outcome windows
  private readonly sampleIntervalS: number;
  private readonly latencyWindowS: number;
  private readonly maxHistorySamples: number;
  private readonly revenuePerRequest: number;
  private readonly baselineP95Ms: number;
  private globalLatencies: WindowLatencySample[] = [];
  private globalLatencyHead = 0;
  private globalOutcomes: WindowOutcomeSample[] = [];
  private globalOutcomeHead = 0;

  // Analytical accumulators (for M/M/1, M/M/c, Little's Law verification)
  private analyticalWarmupS: number;
  private lastAreaTimeS = 0;
  private areaSystemCount = 0;
  private analyticalCompleted = 0;
  private totalSojournS = 0;

  // Logs & snapshots
  private readonly history: MetricSample[] = [];
  private readonly eventLog: SimEventLogEntry[] = [];
  private visualPackets: VisualPacketEvent[] = [];

  // Autoscaler rolling queue-fill history (last 20s)
  private apiQueueHistory: Array<{ timeS: number; fill: number }> = [];

  constructor(config: SimConfig) {
    validateSimConfig(config);
    this.config = this.cloneConfig(config);
    this.rng = new SeededRng(config.seed);

    this.sampleIntervalS = config.sampleIntervalS ?? DEFAULT_SAMPLE_INTERVAL_S;
    this.latencyWindowS = config.latencyWindowS ?? DEFAULT_LATENCY_WINDOW_S;
    this.maxHistorySamples = config.maxHistorySamples ?? DEFAULT_MAX_HISTORY;
    this.revenuePerRequest = config.revenuePerRequest ?? DEFAULT_REVENUE_PER_REQ;
    this.analyticalWarmupS = config.analyticalWarmupS ?? 0;
    this.baselineP95Ms = config.baselineP95Ms ?? this.estimateBaselineP95Ms();

    // Initialize node runtimes
    for (const nodeCfg of this.config.nodes) {
      this.nodes.set(nodeCfg.id, this.createNodeRuntime(nodeCfg, false));
    }

    if (this.config.mode === 'pipeline' && this.config.pipeline) {
      this.apiNodeIds = [...this.config.pipeline.apiNodeIds];
      this.nextDynamicApiIdx = this.apiNodeIds.length + 1;
      if (this.config.pipeline.cache) {
        this.cacheTtlS = this.config.pipeline.cache.ttlS;
        this.cacheHotKeyHitRate = this.config.pipeline.cache.hotKeyHitRate;
        this.cacheExpiresAtS = this.cacheTtlS;
      }
    }

    // Initialize defences
    this.defences = this.cloneDefences(this.config.defences);
    this.syncDefencesObjects(0);

    // Schedule arrival segments
    const sortedArrivals = [...this.config.arrivals].sort((a, b) => a.startS - b.startS);
    const first = sortedArrivals[0]!;
    this.baseLegitRatePerS = first.startS === 0 ? first.ratePerS : 0;
    this.baseMaliciousRatePerS = first.startS === 0 ? (first.maliciousRatePerS ?? 0) : 0;

    for (let i = 0; i < sortedArrivals.length; i += 1) {
      const seg = sortedArrivals[i]!;
      if (seg.startS === 0) continue;
      this.schedule(seg.startS, () => {
        this.baseLegitRatePerS = seg.ratePerS;
        this.baseMaliciousRatePerS = seg.maliciousRatePerS ?? 0;
        this.rescheduleLegitArrival();
        this.rescheduleMaliciousArrival();
      });
    }

    this.rescheduleLegitArrival();
    this.rescheduleMaliciousArrival();

    // First metric sample tick
    this.schedule(this.sampleIntervalS, () => this.onSampleTick());
  }

  public getTimeS(): number {
    return this.nowS;
  }

  public getDefences(): Defences {
    return this.cloneDefences(this.defences);
  }

  public getActiveFaults(): ActiveFault[] {
    return [...this.activeFaults.values()];
  }

  public getLatestSample(): MetricSample {
    if (this.history.length > 0) {
      return this.history[this.history.length - 1]!;
    }
    return this.buildMetricSample();
  }

  public getHistory(): readonly MetricSample[] {
    return this.history;
  }

  public getEventLog(): readonly SimEventLogEntry[] {
    return this.eventLog;
  }

  public drainVisualPackets(): VisualPacketEvent[] {
    if (this.visualPackets.length === 0) return [];
    const batch = this.visualPackets;
    this.visualPackets = [];
    return batch;
  }

  /**
   * Resets analytical accumulators from the current simulation time forward.
   */
  public resetAnalyticalWarmup(): void {
    this.analyticalWarmupS = this.nowS;
    this.lastAreaTimeS = this.nowS;
    this.areaSystemCount = 0;
    this.analyticalCompleted = 0;
    this.totalSojournS = 0;
  }

  public getAnalyticalStats(): AnalyticalStats {
    this.accumulateArea(this.nowS);
    const elapsed = Math.max(0, this.nowS - this.analyticalWarmupS);
    const meanInSystem = elapsed > 0 ? this.areaSystemCount / elapsed : 0;
    const meanSojournS =
      this.analyticalCompleted > 0 ? this.totalSojournS / this.analyticalCompleted : 0;
    const throughput = elapsed > 0 ? this.analyticalCompleted / elapsed : 0;
    const expectedL = throughput * meanSojournS;
    const relError =
      meanInSystem > 1e-9 ? Math.abs(meanInSystem - expectedL) / meanInSystem : 0;

    return {
      warmupS: this.analyticalWarmupS,
      elapsedAfterWarmupS: elapsed,
      completedCount: this.analyticalCompleted,
      throughput,
      meanInSystem,
      meanSojournS,
      littlesLawRelError: relError,
    };
  }

  public advance(dtSeconds: number): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds < 0) {
      throw new SimConfigError('dtSeconds', `Expected finite non-negative dt, got ${String(dtSeconds)}`);
    }
    this.runUntil(this.nowS + dtSeconds);
  }

  public runUntil(targetTimeS: number): void {
    if (!Number.isFinite(targetTimeS) || targetTimeS < this.nowS) {
      throw new SimConfigError(
        'targetTimeS',
        `Target time ${String(targetTimeS)} must be finite and >= current time ${this.nowS}`,
      );
    }
    for (;;) {
      const next = this.heap.peek();
      if (!next || next.timeS > targetTimeS) break;
      this.heap.pop();
      this.accumulateArea(next.timeS);
      this.nowS = next.timeS;
      next.run();
    }
    this.accumulateArea(targetTimeS);
    this.nowS = targetTimeS;
  }

  // ---------------------------------------------------------------------------
  // Live control & chaos injectors
  // ---------------------------------------------------------------------------

  public setBaseArrivalRate(ratePerS: number): void {
    if (!Number.isFinite(ratePerS) || ratePerS < 0) {
      throw new SimConfigError('ratePerS', `Expected finite rate >= 0, got ${String(ratePerS)}`);
    }
    this.baseLegitRatePerS = ratePerS;
    this.rescheduleLegitArrival();
    this.logEvent('config', 'info', `Base arrival rate set to ${ratePerS.toFixed(0)} rps`);
  }

  public updateDefences(patch: DefencesPatch): void {
    const merged: Defences = {
      ...this.defences,
      ...patch,
      retry: patch.retry ? { ...this.defences.retry, ...patch.retry } : { ...this.defences.retry },
    };
    const nodeIds = new Set(this.nodes.keys());
    validateDefences(merged, nodeIds);
    this.defences = this.cloneDefences(merged);
    if (patch.retry && this.savedRetryBeforeStorm) {
      // User explicitly overrode retry policy mid-fault; don't overwrite on fault expiry.
      this.savedRetryBeforeStorm = undefined;
    }
    this.syncDefencesObjects(this.nowS);
    this.syncCredStuffingMultipliers();
    this.logEvent('config', 'info', 'Defence configuration updated');
  }

  public updateNodeTimeout(nodeId: string, timeoutS: number): void {
    assertPositiveArg('timeoutS', timeoutS);
    const node = this.nodes.get(nodeId);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${nodeId}"`);
    }
    node.config.timeoutS = timeoutS;
    this.logEvent('config', 'info', `${node.config.label ?? nodeId} timeout set to ${(timeoutS * 1000).toFixed(0)}ms`, nodeId);
  }

  public getNodeConfig(nodeId: string): NodeConfig {
    const node = this.nodes.get(nodeId);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${nodeId}"`);
    }
    return { ...node.config };
  }

  public updateNodeConfig(
    nodeId: string,
    patch: Partial<Pick<NodeConfig, 'workers' | 'serviceRate' | 'queueCap' | 'timeoutS' | 'failRate'>>,
  ): void {
    const node = this.nodes.get(nodeId);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${nodeId}"`);
    }
    const merged: NodeConfig = {
      ...node.config,
      ...patch,
    };
    validateNodeConfig(merged, nodeId);

    const prevWorkers = node.config.workers;
    node.config = merged;

    if (merged.workers > prevWorkers && node.queue.length > 0) {
      while (node.busy < node.config.workers && node.queue.length > 0) {
        const next = node.queue.shift()!;
        if (next.isCancelled()) continue;
        node.busy += 1;
        next.start();
      }
    }

    const parts: string[] = [];
    if (patch.workers !== undefined) parts.push(`workers=${merged.workers}`);
    if (patch.serviceRate !== undefined) parts.push(`μ=${merged.serviceRate}`);
    if (patch.queueCap !== undefined) parts.push(`qCap=${merged.queueCap}`);
    if (patch.timeoutS !== undefined) parts.push(`to=${(merged.timeoutS * 1000).toFixed(0)}ms`);
    if (patch.failRate !== undefined) parts.push(`fail=${((merged.failRate ?? 0) * 100).toFixed(0)}%`);
    this.logEvent(
      'config',
      'info',
      `${node.config.label ?? nodeId} updated (${parts.join(', ') || 'no changes'})`,
      nodeId,
    );
  }

  public scaleApiNodesImmediate(targetCount: number): void {
    if (this.config.mode !== 'pipeline') return;
    const clamped = Math.max(1, Math.min(12, Math.trunc(targetCount)));
    const active = this.getActiveAcceptingApiNodes();
    if (clamped > active.length) {
      const toAdd = clamped - active.length;
      for (let i = 0; i < toAdd; i += 1) {
        this.spawnApiNode(0);
      }
      this.logEvent('scaler', 'info', `API pool scaled immediately to ${clamped} nodes`);
    } else if (clamped < active.length) {
      const toDrain = active.length - clamped;
      for (let i = 0; i < toDrain; i += 1) {
        this.drainOneApiNode();
      }
    }
  }

  public injectDdos(ratePerS: number, durationS: number): number {
    assertPositiveArg('ratePerS', ratePerS);
    assertPositiveArg('durationS', durationS);
    const faultId = this.nextFaultId++;
    this.ddosExtraRates.set(faultId, ratePerS);
    this.activeFaults.set(faultId, {
      id: faultId,
      kind: 'ddos',
      startedAtS: this.nowS,
      endsAtS: this.nowS + durationS,
      magnitude: ratePerS,
    });
    this.rescheduleMaliciousArrival();
    this.logEvent(
      'injection',
      'critical',
      `DDoS flood injected: +${ratePerS.toFixed(0)} bot rps for ${durationS.toFixed(0)}s`,
    );
    this.schedule(this.nowS + durationS, () => {
      if (!this.activeFaults.delete(faultId)) return;
      this.ddosExtraRates.delete(faultId);
      this.rescheduleMaliciousArrival();
      this.logEvent('injection', 'info', `DDoS flood ended (+${ratePerS.toFixed(0)} rps)`);
    });
    return faultId;
  }

  public injectLatencySpike(nodeId: string, factor: number, durationS: number): number {
    assertPositiveArg('factor', factor);
    assertPositiveArg('durationS', durationS);
    const node = this.nodes.get(nodeId);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${nodeId}"`);
    }
    const faultId = this.nextFaultId++;
    node.latencyMultipliers.set(faultId, factor);
    this.recomputeNodeLatencyFactor(node);
    this.activeFaults.set(faultId, {
      id: faultId,
      kind: 'latency',
      nodeId,
      startedAtS: this.nowS,
      endsAtS: this.nowS + durationS,
      magnitude: factor,
    });
    this.logEvent(
      'injection',
      'warn',
      `${node.config.label ?? nodeId} latency spike x${factor.toFixed(1)} for ${durationS.toFixed(0)}s`,
      nodeId,
    );
    this.schedule(this.nowS + durationS, () => {
      if (!this.activeFaults.delete(faultId)) return;
      node.latencyMultipliers.delete(faultId);
      this.recomputeNodeLatencyFactor(node);
      this.logEvent('injection', 'info', `${node.config.label ?? nodeId} latency recovered`, nodeId);
    });
    return faultId;
  }

  public injectNodeCrash(nodeId: string, durationS: number): number {
    assertPositiveArg('durationS', durationS);
    const node = this.nodes.get(nodeId);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${nodeId}"`);
    }
    const faultId = this.nextFaultId++;
    node.crashCount += 1;
    node.status = 'crashed';
    this.activeFaults.set(faultId, {
      id: faultId,
      kind: 'crash',
      nodeId,
      startedAtS: this.nowS,
      endsAtS: this.nowS + durationS,
      magnitude: 1,
    });
    // Fail any queued items waiting on the crashed node immediately so they never stall.
    const queued = node.queue;
    node.queue = [];
    for (const entry of queued) {
      if (!entry.isCancelled() && entry.onQueueDrop) {
        entry.onQueueDrop();
      }
    }
    this.logEvent(
      'injection',
      'critical',
      `${node.config.label ?? nodeId} crashed for ${durationS.toFixed(0)}s`,
      nodeId,
    );
    if (nodeId === this.config.pipeline?.wafId) {
      this.syncCredStuffingMultipliers();
    }
    this.schedule(this.nowS + durationS, () => {
      if (!this.activeFaults.delete(faultId)) return;
      node.crashCount = Math.max(0, node.crashCount - 1);
      if (node.crashCount === 0 && node.status === 'crashed') {
        node.status = 'ok';
        if (nodeId === this.config.pipeline?.wafId) {
          this.syncCredStuffingMultipliers();
        }
        this.logEvent('injection', 'info', `${node.config.label ?? nodeId} restored`, nodeId);
      }
    });
    return faultId;
  }

  /**
   * Immediately clears all active latency multipliers, crashes, and queued drops on a node.
   */
  public fixNode(nodeId: string): void {
    const node = this.nodes.get(nodeId);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${nodeId}"`);
    }
    const hadFault =
      node.status === 'crashed' ||
      node.crashCount > 0 ||
      node.latencyMultipliers.size > 0;

    node.crashCount = 0;
    if (node.status === 'crashed') {
      node.status = 'ok';
    }
    node.latencyMultipliers.clear();
    this.recomputeNodeLatencyFactor(node);

    let clearedMalicious = false;
    for (const [faultId, fault] of [...this.activeFaults.entries()]) {
      if (fault.nodeId === nodeId) {
        this.activeFaults.delete(faultId);
        if (this.ddosExtraRates.delete(faultId)) {
          clearedMalicious = true;
        }
        if (this.savedRetryBeforeStorm && this.savedRetryBeforeStorm.faultId === faultId) {
          this.defences.retry = this.savedRetryBeforeStorm.retry;
          this.savedRetryBeforeStorm = undefined;
        }
      }
    }
    if (clearedMalicious) {
      this.rescheduleMaliciousArrival();
    }
    if (nodeId === this.config.pipeline?.wafId) {
      this.syncCredStuffingMultipliers();
    }

    this.logEvent(
      'config',
      'info',
      hadFault
        ? `${node.config.label ?? nodeId} fixed — restored to healthy baseline`
        : `${node.config.label ?? nodeId} verified healthy (1.0x)`,
      nodeId,
    );
  }

  /**
   * Temporarily accelerates a node by reducing its service time (e.g. factor=0.5 => 2x faster).
   */
  public boostNode(nodeId: string, speedupFactor = 2, durationS = 12): number {
    assertPositiveArg('speedupFactor', speedupFactor);
    assertPositiveArg('durationS', durationS);
    const node = this.nodes.get(nodeId);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${nodeId}"`);
    }
    const faultId = this.nextFaultId++;
    const latencyMult = 1 / speedupFactor;
    node.latencyMultipliers.set(faultId, latencyMult);
    this.recomputeNodeLatencyFactor(node);
    this.activeFaults.set(faultId, {
      id: faultId,
      kind: 'latency',
      nodeId,
      startedAtS: this.nowS,
      endsAtS: this.nowS + durationS,
      magnitude: latencyMult,
    });
    this.logEvent(
      'config',
      'info',
      `${node.config.label ?? nodeId} boosted ${speedupFactor.toFixed(1)}x faster for ${durationS.toFixed(0)}s`,
      nodeId,
    );
    this.schedule(this.nowS + durationS, () => {
      if (!this.activeFaults.delete(faultId)) return;
      node.latencyMultipliers.delete(faultId);
      this.recomputeNodeLatencyFactor(node);
      this.logEvent('config', 'info', `${node.config.label ?? nodeId} boost ended`, nodeId);
    });
    return faultId;
  }

  public injectRetryStorm(durationS = 20, targetNodeId?: string, latencyFactor = 6): number {
    assertPositiveArg('durationS', durationS);
    assertPositiveArg('latencyFactor', latencyFactor);
    const resolvedTarget =
      targetNodeId ??
      this.config.pipeline?.dbId ??
      this.config.pipeline?.externalId ??
      this.config.primaryNodeId ??
      this.config.nodes[0]!.id;
    const node = this.nodes.get(resolvedTarget);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${resolvedTarget}"`);
    }
    const faultId = this.nextFaultId++;
    if (!this.savedRetryBeforeStorm) {
      this.savedRetryBeforeStorm = { faultId, retry: { ...this.defences.retry } };
    }
    this.defences.retry = {
      policy: 'blind',
      maxRetries: Math.max(3, this.defences.retry.maxRetries),
      baseS: this.defences.retry.baseS,
    };
    node.latencyMultipliers.set(faultId, latencyFactor);
    this.recomputeNodeLatencyFactor(node);
    this.activeFaults.set(faultId, {
      id: faultId,
      kind: 'retry-storm',
      nodeId: resolvedTarget,
      startedAtS: this.nowS,
      endsAtS: this.nowS + durationS,
      magnitude: latencyFactor,
    });
    this.logEvent(
      'injection',
      'critical',
      `Retry storm: ${node.config.label ?? resolvedTarget} slowed x${latencyFactor.toFixed(0)} + blind retries`,
      resolvedTarget,
    );
    this.schedule(this.nowS + durationS, () => {
      if (!this.activeFaults.delete(faultId)) return;
      node.latencyMultipliers.delete(faultId);
      this.recomputeNodeLatencyFactor(node);
      if (this.savedRetryBeforeStorm && this.savedRetryBeforeStorm.faultId === faultId) {
        this.defences.retry = this.savedRetryBeforeStorm.retry;
        this.savedRetryBeforeStorm = undefined;
      }
      this.logEvent('injection', 'info', 'Retry storm ended', resolvedTarget);
    });
    return faultId;
  }

  /**
   * Simulates a credential-stuffing / password-stealer attack: injects malicious
   * login attempts at the edge while amplifying auth/hash CPU cost (3.5x) on target node.
   */
  public injectCredentialStuffing(
    ratePerS: number,
    durationS: number,
    targetNodeId?: string,
  ): number {
    assertPositiveArg('ratePerS', ratePerS);
    assertPositiveArg('durationS', durationS);
    const resolvedTarget =
      targetNodeId ??
      this.config.pipeline?.tlsId ??
      this.config.pipeline?.apiNodeIds[0] ??
      this.config.primaryNodeId ??
      this.config.nodes[0]!.id;
    const node = this.nodes.get(resolvedTarget);
    if (!node) {
      throw new SimConfigError('nodeId', `Unknown node "${resolvedTarget}"`);
    }
    const faultId = this.nextFaultId++;
    this.ddosExtraRates.set(faultId, ratePerS);
    node.latencyMultipliers.set(faultId, this.computeCredStuffingMultiplier());
    this.recomputeNodeLatencyFactor(node);
    this.activeFaults.set(faultId, {
      id: faultId,
      kind: 'cred-stuffing',
      nodeId: resolvedTarget,
      startedAtS: this.nowS,
      endsAtS: this.nowS + durationS,
      magnitude: ratePerS,
    });
    this.rescheduleMaliciousArrival();
    this.logEvent(
      'injection',
      'critical',
      `Password stealer / credential stuffing: +${ratePerS.toFixed(0)} rps, ${node.config.label ?? resolvedTarget} ×3.5`,
      resolvedTarget,
    );
    this.schedule(this.nowS + durationS, () => {
      if (!this.activeFaults.delete(faultId)) return;
      this.ddosExtraRates.delete(faultId);
      node.latencyMultipliers.delete(faultId);
      this.recomputeNodeLatencyFactor(node);
      this.rescheduleMaliciousArrival();
      this.logEvent(
        'injection',
        'info',
        `Password stealer wave ended (+${ratePerS.toFixed(0)} rps)`,
        resolvedTarget,
      );
    });
    return faultId;
  }

  /**
   * Immediately clears all active DDoS floods, latency spikes/boosts, crashes, and retry storms.
   */
  public clearAllFaults(): void {
    this.ddosExtraRates.clear();
    this.activeFaults.clear();
    if (this.savedRetryBeforeStorm) {
      this.defences.retry = this.savedRetryBeforeStorm.retry;
      this.savedRetryBeforeStorm = undefined;
    }
    for (const node of this.nodes.values()) {
      node.crashCount = 0;
      if (node.status === 'crashed') {
        node.status = 'ok';
      }
      node.latencyMultipliers.clear();
      this.recomputeNodeLatencyFactor(node);
    }
    this.rescheduleMaliciousArrival();
    this.logEvent('config', 'info', 'All active faults cleared');
  }

  public injectCacheExpire(): void {
    if (!this.config.pipeline?.cacheId) {
      this.logEvent('cache', 'warn', 'Cache expire ignored: preset has no cache node');
      return;
    }
    this.cacheExpiresAtS = this.nowS;
    this.logEvent(
      'cache',
      'warn',
      this.defences.cacheCoalescing
        ? 'Hot cache expired (singleflight coalescing active)'
        : 'Hot cache expired — stampede risk',
      this.config.pipeline.cacheId,
    );
  }

  // ---------------------------------------------------------------------------
  // Arrival scheduling
  // ---------------------------------------------------------------------------

  private totalMaliciousRate(): number {
    let extra = 0;
    for (const r of this.ddosExtraRates.values()) extra += r;
    return this.baseMaliciousRatePerS + extra;
  }

  private rescheduleLegitArrival(): void {
    const gen = ++this.legitArrivalGen;
    const rate = this.baseLegitRatePerS;
    if (rate <= 0) return;
    const dt = this.rng.exp(rate);
    this.schedule(this.nowS + dt, () => {
      if (gen !== this.legitArrivalGen) return;
      this.onArrival(false);
      this.rescheduleLegitArrival();
    });
  }

  private rescheduleMaliciousArrival(): void {
    const gen = ++this.maliciousArrivalGen;
    const rate = this.totalMaliciousRate();
    if (rate <= 0) return;
    const dt = this.rng.exp(rate);
    this.schedule(this.nowS + dt, () => {
      if (gen !== this.maliciousArrivalGen) return;
      this.onArrival(true);
      this.rescheduleMaliciousArrival();
    });
  }

  private onArrival(malicious: boolean): void {
    const req: UserRequest = {
      id: this.nextReqId++,
      arrivalTimeS: this.nowS,
      malicious,
      settled: false,
      attempts: 0,
    };
    this.arrivalsTotal += 1;
    if (malicious) {
      this.maliciousArrivalsTotal += 1;
    } else {
      this.legitArrivalsTotal += 1;
    }
    this.inFlight += 1;
    this.startAttempt(req, 0);
  }

  // ---------------------------------------------------------------------------
  // Attempt lifecycle (single-node vs pipeline)
  // ---------------------------------------------------------------------------

  private startAttempt(req: UserRequest, attemptIndex: number): void {
    if (req.settled) return;
    req.attempts += 1;
    this.totalAttempts += 1;

    const attempt: AttemptContext = {
      id: this.nextAttemptId++,
      req,
      attemptIndex,
      startTimeS: this.nowS,
      settled: false,
      aborted: false,
      apiHoldingWorker: false,
      apiStage: 'queued',
    };

    if (this.config.mode === 'single-node') {
      const targetId = this.config.primaryNodeId ?? this.config.nodes[0]!.id;
      this.runSingleNodeAttempt(attempt, targetId);
      return;
    }

    this.runPipelineAttempt(attempt);
  }

  private runSingleNodeAttempt(attempt: AttemptContext, nodeId: string): void {
    // Edge rate limiter check
    if (this.tokenBucket && this.defences.rateLimiter?.enabled) {
      if (!this.tokenBucket.tryConsume(this.nowS)) {
        this.emitVisualPacket('source', nodeId, '429', attempt.req.malicious, attempt.attemptIndex > 0);
        this.finishAttempt(attempt, '429');
        return;
      }
    }

    const node = this.nodes.get(nodeId)!;
    if (node.status === 'crashed') {
      node.dropped503 += 1;
      node.errors += 1;
      this.finishAttempt(attempt, '503');
      return;
    }

    // Circuit breaker check (when configured on the single node)
    const breaker = this.breakers.get(nodeId);
    let isProbe = false;
    if (breaker && breaker.config.enabled) {
      const check = breaker.allow(this.nowS);
      if (check.transition) {
        this.logBreakerTransition(nodeId, check.transition);
      }
      if (!check.allowed) {
        node.dropped503 += 1;
        this.finishAttempt(attempt, '503');
        return;
      }
      isProbe = check.isProbe;
    }

    const enterTimeS = this.nowS;
    const deadlineS = enterTimeS + node.config.timeoutS;
    const hasFiniteTimeout = node.config.timeoutS < 1_000;

    if (hasFiniteTimeout) {
      this.schedule(deadlineS, () => {
        if (attempt.settled || attempt.aborted) return;
        attempt.aborted = true;
        node.errors += 1;
        if (breaker) {
          const tr = breaker.record(this.nowS, false, isProbe);
          if (tr) this.logBreakerTransition(nodeId, tr);
        }
        this.finishAttempt(attempt, 'timeout');
      });
    }

    const admitted = this.enqueueOrRun(node, {
      enqueuedAtS: enterTimeS,
      isCancelled: () => attempt.settled || attempt.aborted,
      onQueueDrop: () => {
        if (attempt.settled || attempt.aborted) return;
        node.dropped503 += 1;
        node.errors += 1;
        if (breaker) {
          const tr = breaker.record(this.nowS, false, isProbe);
          if (tr) this.logBreakerTransition(nodeId, tr);
        }
        this.finishAttempt(attempt, '503');
      },
      start: () => {
        const serviceTimeS = this.sampleServiceTime(node);
        this.schedule(this.nowS + serviceTimeS, () => {
          this.releaseWorkerAndDrain(node);
          const nodeMs = (this.nowS - enterTimeS) * 1000;
          const failByProb =
            node.config.failRate !== undefined && this.rng.chance(node.config.failRate);
          node.completed += 1;
          this.recordNodeTelemetry(node, nodeMs, !failByProb);

          if (attempt.settled || attempt.aborted) return;
          if (breaker) {
            const tr = breaker.record(this.nowS, !failByProb, isProbe);
            if (tr) this.logBreakerTransition(nodeId, tr);
          }
          if (failByProb) {
            node.errors += 1;
            this.finishAttempt(attempt, '503');
          } else {
            this.finishAttempt(attempt, 'success');
          }
        });
      },
    });

    if (!admitted) {
      node.dropped503 += 1;
      node.errors += 1;
      if (breaker) {
        const tr = breaker.record(this.nowS, false, isProbe);
        if (tr) this.logBreakerTransition(nodeId, tr);
      }
      this.finishAttempt(attempt, '503');
    }
  }

  private runPipelineAttempt(attempt: AttemptContext): void {
    const p = this.config.pipeline!;
    const isRetry = attempt.attemptIndex > 0;

    // 1. Optional DNS hop
    const afterDns = () => {
      if (attempt.settled) return;
      // 2. Optional WAF hop
      if (p.wafId) {
        const wafNode = this.nodes.get(p.wafId)!;
        this.runEdgeHop(attempt, p.dnsId ?? 'source', p.wafId, () => {
          if (attempt.req.malicious && this.defences.waf?.enabled) {
            if (this.rng.chance(this.defences.waf.detectRate)) {
              wafNode.completed += 1;
              this.emitVisualPacket(p.wafId!, 'source', 'blocked', true, isRetry);
              this.finishAttempt(attempt, 'blocked');
              return;
            }
          }
          afterWaf();
        });
      } else {
        afterWaf();
      }
    };

    const afterWaf = () => {
      if (attempt.settled) return;
      // 2b. Optional TLS / Encryption hop
      if (p.tlsId) {
        this.runEdgeHop(attempt, p.wafId ?? p.dnsId ?? 'source', p.tlsId, afterTls);
      } else {
        afterTls();
      }
    };

    const afterTls = () => {
      if (attempt.settled) return;
      // 3. Edge Token Bucket rate limiter
      const fromNode = p.tlsId ?? p.wafId ?? p.dnsId ?? 'source';
      const nextNode = p.lbId ?? this.apiNodeIds[0] ?? 'api-1';
      if (this.tokenBucket && this.defences.rateLimiter?.enabled) {
        if (!this.tokenBucket.tryConsume(this.nowS)) {
          this.emitVisualPacket(fromNode, nextNode, '429', attempt.req.malicious, isRetry);
          this.finishAttempt(attempt, '429');
          return;
        }
      }

      // 4. Optional LB hop -> API pool
      if (p.lbId) {
        this.runEdgeHop(attempt, fromNode, p.lbId, () => {
          this.dispatchToApiPool(attempt, p.lbId!);
        });
      } else {
        this.dispatchToApiPool(attempt, fromNode);
      }
    };

    if (p.dnsId) {
      this.runEdgeHop(attempt, 'source', p.dnsId, afterDns);
    } else {
      afterDns();
    }
  }

  private runEdgeHop(
    attempt: AttemptContext,
    fromId: string,
    nodeId: string,
    onDone: () => void,
  ): void {
    const node = this.nodes.get(nodeId)!;
    this.emitVisualPacket(fromId, nodeId, 'inflight', attempt.req.malicious, attempt.attemptIndex > 0);
    if (node.status === 'crashed') {
      node.dropped503 += 1;
      node.errors += 1;
      this.recordNodeTelemetry(node, 0, false);
      this.finishAttempt(attempt, '503');
      return;
    }

    const enterS = this.nowS;
    const admitted = this.enqueueOrRun(node, {
      enqueuedAtS: enterS,
      isCancelled: () => attempt.settled,
      onQueueDrop: () => {
        if (attempt.settled) return;
        node.dropped503 += 1;
        node.errors += 1;
        this.recordNodeTelemetry(node, (this.nowS - enterS) * 1000, false);
        this.finishAttempt(attempt, '503');
      },
      start: () => {
        const dt = this.sampleServiceTime(node);
        this.schedule(this.nowS + dt, () => {
          this.releaseWorkerAndDrain(node);
          node.completed += 1;
          this.recordNodeTelemetry(node, (this.nowS - enterS) * 1000, true);
          if (!attempt.settled) onDone();
        });
      },
    });

    if (!admitted) {
      node.dropped503 += 1;
      node.errors += 1;
      this.recordNodeTelemetry(node, 0, false);
      this.finishAttempt(attempt, '503');
    }
  }

  private dispatchToApiPool(attempt: AttemptContext, fromId: string): void {
    const apiNode = this.pickApiNode();
    if (!apiNode) {
      this.finishAttempt(attempt, '503');
      return;
    }

    const nodeId = apiNode.config.id;
    attempt.apiNodeId = nodeId;
    this.emitVisualPacket(fromId, nodeId, 'inflight', attempt.req.malicious, attempt.attemptIndex > 0);

    const enterS = this.nowS;
    const deadlineS = enterS + apiNode.config.timeoutS;

    // Schedule API caller deadline: releases API worker on timeout while leaving
    // any already-dispatched downstream RPC running as genuine zombie work.
    this.schedule(deadlineS, () => {
      if (attempt.settled || attempt.aborted) return;
      attempt.aborted = true;
      if (attempt.onTimeoutCancel) {
        attempt.onTimeoutCancel();
        attempt.onTimeoutCancel = undefined;
      }
      if (attempt.apiHoldingWorker) {
        attempt.apiHoldingWorker = false;
        this.releaseWorkerAndDrain(apiNode);
      }
      attempt.apiStage = 'done';
      apiNode.errors += 1;
      this.recordNodeTelemetry(apiNode, (this.nowS - enterS) * 1000, false);
      this.emitVisualPacket(nodeId, fromId, 'timeout', attempt.req.malicious, attempt.attemptIndex > 0);
      this.finishAttempt(attempt, 'timeout');
    });

    const admitted = this.enqueueOrRun(apiNode, {
      enqueuedAtS: enterS,
      isCancelled: () => attempt.settled || attempt.aborted,
      onQueueDrop: () => {
        if (attempt.settled || attempt.aborted) return;
        attempt.apiStage = 'done';
        apiNode.dropped503 += 1;
        apiNode.errors += 1;
        this.recordNodeTelemetry(apiNode, (this.nowS - enterS) * 1000, false);
        this.finishAttempt(attempt, '503');
      },
      start: () => {
        if (attempt.settled || attempt.aborted) {
          this.releaseWorkerAndDrain(apiNode);
          return;
        }
        attempt.apiHoldingWorker = true;
        attempt.apiStage = 'cpu';

        const cpuDt = this.sampleServiceTime(apiNode);
        this.schedule(this.nowS + cpuDt, () => {
          if (attempt.settled || attempt.aborted) return;
          if (apiNode.config.failRate !== undefined && this.rng.chance(apiNode.config.failRate)) {
            this.completeApiAttempt(attempt, apiNode, enterS, '503');
            return;
          }
          attempt.apiStage = 'downstream';
          this.runApiDownstream(attempt, apiNode, enterS);
        });
      },
    });

    if (!admitted) {
      attempt.apiStage = 'done';
      apiNode.dropped503 += 1;
      apiNode.errors += 1;
      this.recordNodeTelemetry(apiNode, 0, false);
      this.emitVisualPacket(nodeId, fromId, '503', attempt.req.malicious, attempt.attemptIndex > 0);
      this.finishAttempt(attempt, '503');
    }
  }

  private runApiDownstream(attempt: AttemptContext, apiNode: NodeRuntime, enterS: number): void {
    const p = this.config.pipeline!;
    const callCache =
      (p.cacheId !== undefined || p.dbId !== undefined) &&
      this.rng.chance(p.cacheCallProb ?? 1.0);
    const callServer =
      p.serverId !== undefined && this.rng.chance(p.serverCallProb ?? 0.6);
    const callExternal =
      p.externalId !== undefined && this.rng.chance(p.externalCallProb ?? 0);

    const afterServer = () => {
      if (attempt.settled || attempt.aborted) return;
      if (callExternal && p.externalId) {
        this.callDownstreamNode(
          attempt,
          apiNode.config.id,
          p.externalId,
          () => this.completeApiAttempt(attempt, apiNode, enterS, 'success'),
          (err) => this.completeApiAttempt(attempt, apiNode, enterS, err),
        );
      } else {
        this.completeApiAttempt(attempt, apiNode, enterS, 'success');
      }
    };

    const afterCacheDb = () => {
      if (attempt.settled || attempt.aborted) return;
      if (callServer && p.serverId) {
        this.callDownstreamNode(
          attempt,
          apiNode.config.id,
          p.serverId,
          afterServer,
          (err) => this.completeApiAttempt(attempt, apiNode, enterS, err),
        );
      } else {
        afterServer();
      }
    };

    if (!callCache) {
      afterCacheDb();
      return;
    }

    if (p.cacheId) {
      this.callCacheThenDb(
        attempt,
        apiNode.config.id,
        p.cacheId,
        p.dbId,
        afterCacheDb,
        (err) => this.completeApiAttempt(attempt, apiNode, enterS, err),
      );
    } else if (p.dbId) {
      this.callDownstreamNode(
        attempt,
        apiNode.config.id,
        p.dbId,
        afterCacheDb,
        (err) => this.completeApiAttempt(attempt, apiNode, enterS, err),
      );
    } else {
      afterCacheDb();
    }
  }

  private callCacheThenDb(
    attempt: AttemptContext,
    fromId: string,
    cacheId: string,
    dbId: string | undefined,
    onSuccess: () => void,
    onFailure: (outcome: RequestOutcome) => void,
  ): void {
    const cacheNode = this.nodes.get(cacheId)!;
    this.emitVisualPacket(fromId, cacheId, 'inflight', attempt.req.malicious, attempt.attemptIndex > 0);
    if (cacheNode.status === 'crashed') {
      cacheNode.dropped503 += 1;
      cacheNode.errors += 1;
      this.recordNodeTelemetry(cacheNode, 0, false);
      onFailure('503');
      return;
    }

    const enterS = this.nowS;
    const admitted = this.enqueueOrRun(cacheNode, {
      enqueuedAtS: enterS,
      isCancelled: () => attempt.settled || attempt.aborted,
      onQueueDrop: () => {
        if (attempt.settled || attempt.aborted) return;
        cacheNode.dropped503 += 1;
        cacheNode.errors += 1;
        this.recordNodeTelemetry(cacheNode, (this.nowS - enterS) * 1000, false);
        onFailure('503');
      },
      start: () => {
        const dt = this.sampleServiceTime(cacheNode);
        this.schedule(this.nowS + dt, () => {
          this.releaseWorkerAndDrain(cacheNode);
          cacheNode.completed += 1;
          this.recordNodeTelemetry(cacheNode, (this.nowS - enterS) * 1000, true);
          if (attempt.settled || attempt.aborted) return;

          const isFresh = this.nowS < this.cacheExpiresAtS;
          if (isFresh && this.rng.chance(this.cacheHotKeyHitRate)) {
            this.cacheHitsTotal += 1;
            this.emitVisualPacket(cacheId, fromId, 'success', attempt.req.malicious, attempt.attemptIndex > 0);
            onSuccess();
            return;
          }

          this.cacheMissesTotal += 1;
          if (!dbId) {
            onSuccess();
            return;
          }

          const coalesce = Boolean(this.defences.cacheCoalescing);
          if (coalesce && this.cacheFillInFlight) {
            this.cacheCoalescedTotal += 1;
            const waiter: CoalescedWaiter = {
              cancelled: false,
              resolveOk: () => {
                if (attempt.settled || attempt.aborted) return;
                attempt.onTimeoutCancel = undefined;
                this.emitVisualPacket(cacheId, fromId, 'success', attempt.req.malicious, attempt.attemptIndex > 0, true);
                onSuccess();
              },
              resolveFail: (outcome) => {
                if (attempt.settled || attempt.aborted) return;
                attempt.onTimeoutCancel = undefined;
                onFailure(outcome);
              },
            };
            this.coalescedWaiters.push(waiter);
            attempt.onTimeoutCancel = () => {
              waiter.cancelled = true;
            };
            return;
          }

          const isLeader = coalesce && !this.cacheFillInFlight;
          if (isLeader) {
            this.cacheFillInFlight = true;
          }

          this.dbQueriesTotal += 1;
          this.callDownstreamNode(
            attempt,
            cacheId,
            dbId,
            () => {
              this.cacheExpiresAtS = this.nowS + this.cacheTtlS;
              if (isLeader) {
                this.cacheFillInFlight = false;
                const waiters = this.coalescedWaiters;
                this.coalescedWaiters = [];
                for (const w of waiters) {
                  if (!w.cancelled) w.resolveOk();
                }
              }
              if (!attempt.settled && !attempt.aborted) onSuccess();
            },
            (err) => {
              if (isLeader) {
                this.cacheFillInFlight = false;
                const waiters = this.coalescedWaiters;
                this.coalescedWaiters = [];
                for (const w of waiters) {
                  if (!w.cancelled) w.resolveFail(err);
                }
              }
              if (!attempt.settled && !attempt.aborted) onFailure(err);
            },
            /* allowZombieLeaderCallback */ isLeader,
          );
        });
      },
    });

    if (!admitted) {
      cacheNode.dropped503 += 1;
      cacheNode.errors += 1;
      this.recordNodeTelemetry(cacheNode, 0, false);
      onFailure('503');
    }
  }

  private callDownstreamNode(
    attempt: AttemptContext,
    fromId: string,
    targetId: string,
    onSuccess: () => void,
    onFailure: (outcome: RequestOutcome) => void,
    alwaysInvokeCallback = false,
  ): void {
    const target = this.nodes.get(targetId)!;
    const breaker = this.breakers.get(targetId);
    let isProbe = false;

    if (breaker && breaker.config.enabled) {
      const check = breaker.allow(this.nowS);
      if (check.transition) {
        this.logBreakerTransition(targetId, check.transition);
      }
      if (!check.allowed) {
        target.dropped503 += 1;
        this.emitVisualPacket(targetId, fromId, '503', attempt.req.malicious, attempt.attemptIndex > 0);
        onFailure('503');
        return;
      }
      isProbe = check.isProbe;
    }

    this.emitVisualPacket(fromId, targetId, 'inflight', attempt.req.malicious, attempt.attemptIndex > 0);

    if (target.status === 'crashed') {
      target.dropped503 += 1;
      target.errors += 1;
      this.recordNodeTelemetry(target, 0, false);
      if (breaker) {
        const tr = breaker.record(this.nowS, false, isProbe);
        if (tr) this.logBreakerTransition(targetId, tr);
      }
      onFailure('503');
      return;
    }

    const enterS = this.nowS;
    const admitted = this.enqueueOrRun(target, {
      enqueuedAtS: enterS,
      isCancelled: () => !alwaysInvokeCallback && (attempt.settled || attempt.aborted),
      onQueueDrop: () => {
        target.dropped503 += 1;
        target.errors += 1;
        this.recordNodeTelemetry(target, (this.nowS - enterS) * 1000, false);
        if (breaker) {
          const tr = breaker.record(this.nowS, false, isProbe);
          if (tr) this.logBreakerTransition(targetId, tr);
        }
        onFailure('503');
      },
      start: () => {
        const dt = this.sampleServiceTime(target);
        this.schedule(this.nowS + dt, () => {
          this.releaseWorkerAndDrain(target);
          const nodeMs = (this.nowS - enterS) * 1000;
          const failByProb =
            target.config.failRate !== undefined && this.rng.chance(target.config.failRate);
          // Even if the caller already timed out, the downstream work genuinely ran (zombie work).
          const callerTimedOut = attempt.aborted;
          const ok = !failByProb && !callerTimedOut;
          target.completed += 1;
          this.recordNodeTelemetry(target, nodeMs, ok);
          if (failByProb) target.errors += 1;
          if (breaker) {
            const tr = breaker.record(this.nowS, ok, isProbe);
            if (tr) this.logBreakerTransition(targetId, tr);
          }
          if (failByProb) {
            if (alwaysInvokeCallback || !attempt.aborted) onFailure('503');
          } else {
            if (alwaysInvokeCallback || !attempt.aborted) {
              if (!attempt.aborted) {
                this.emitVisualPacket(targetId, fromId, 'success', attempt.req.malicious, attempt.attemptIndex > 0);
              }
              onSuccess();
            }
          }
        });
      },
    });

    if (!admitted) {
      target.dropped503 += 1;
      target.errors += 1;
      this.recordNodeTelemetry(target, 0, false);
      if (breaker) {
        const tr = breaker.record(this.nowS, false, isProbe);
        if (tr) this.logBreakerTransition(targetId, tr);
      }
      onFailure('503');
    }
  }

  private completeApiAttempt(
    attempt: AttemptContext,
    apiNode: NodeRuntime,
    enterS: number,
    outcome: RequestOutcome,
  ): void {
    if (attempt.settled || attempt.aborted) return;
    if (attempt.apiHoldingWorker) {
      attempt.apiHoldingWorker = false;
      this.releaseWorkerAndDrain(apiNode);
    }
    attempt.apiStage = 'done';
    const nodeMs = (this.nowS - enterS) * 1000;
    const ok = outcome === 'success';
    apiNode.completed += 1;
    if (!ok) apiNode.errors += 1;
    this.recordNodeTelemetry(apiNode, nodeMs, ok);
    this.emitVisualPacket(
      apiNode.config.id,
      this.config.pipeline?.lbId ?? 'source',
      outcome,
      attempt.req.malicious,
      attempt.attemptIndex > 0,
    );
    this.finishAttempt(attempt, outcome);
  }

  private finishAttempt(attempt: AttemptContext, outcome: RequestOutcome): void {
    if (attempt.settled) return;
    attempt.settled = true;

    const req = attempt.req;
    if (req.settled) return;

    if (outcome === 'success') {
      this.settleUserRequest(req, 'success');
      return;
    }

    // Blocked malicious requests never retry.
    if (outcome === 'blocked') {
      this.settleUserRequest(req, 'blocked');
      return;
    }

    const retryCfg = this.defences.retry;
    const canRetry = retryCfg.policy !== 'none' && attempt.attemptIndex < retryCfg.maxRetries;

    if (!canRetry) {
      this.settleUserRequest(req, outcome);
      return;
    }

    const nextAttempt = attempt.attemptIndex + 1;
    const delayS =
      retryCfg.policy === 'blind'
        ? 0
        : this.rng.uniform(0, retryCfg.baseS * 2 ** attempt.attemptIndex);

    this.schedule(this.nowS + delayS, () => {
      this.startAttempt(req, nextAttempt);
    });
  }

  private settleUserRequest(req: UserRequest, outcome: RequestOutcome): void {
    if (req.settled) return;
    req.settled = true;
    this.inFlight -= 1;

    const latencyMs = (this.nowS - req.arrivalTimeS) * 1000;
    const ok = outcome === 'success';

    if (outcome === 'success') {
      this.succeededTotal += 1;
    } else if (outcome === '429') {
      this.droppedTotal += 1;
      this.rateLimitedTotal += 1;
      if (!req.malicious) this.revenueLoss += this.revenuePerRequest;
    } else if (outcome === 'blocked') {
      this.droppedTotal += 1;
      this.blockedTotal += 1;
    } else if (outcome === 'timeout') {
      this.failedTotal += 1;
      this.timeoutTotal += 1;
      if (!req.malicious) this.revenueLoss += this.revenuePerRequest;
    } else {
      this.failedTotal += 1;
      this.serverErrorTotal += 1;
      if (!req.malicious) this.revenueLoss += this.revenuePerRequest;
    }

    // Record global telemetry (exclude WAF-blocked bots from user-facing latency/error rate)
    if (outcome !== 'blocked') {
      this.globalLatencies.push({ timeS: this.nowS, ms: latencyMs });
      this.globalOutcomes.push({ timeS: this.nowS, ok });
    }

    if (this.nowS >= this.analyticalWarmupS) {
      this.analyticalCompleted += 1;
      this.totalSojournS += this.nowS - req.arrivalTimeS;
    }
  }

  // ---------------------------------------------------------------------------
  // Queueing primitives
  // ---------------------------------------------------------------------------

  private enqueueOrRun(node: NodeRuntime, entry: QueueEntry): boolean {
    if (node.busy < node.config.workers) {
      node.busy += 1;
      entry.start();
      return true;
    }
    if (node.queue.length >= node.config.queueCap) {
      return false;
    }
    node.queue.push(entry);
    return true;
  }

  private releaseWorkerAndDrain(node: NodeRuntime): void {
    node.busy = Math.max(0, node.busy - 1);
    while (node.busy < node.config.workers && node.queue.length > 0) {
      const next = node.queue.shift()!;
      if (next.isCancelled()) continue;
      node.busy += 1;
      next.start();
    }
    // Complete graceful scale-down once drained.
    if (node.status === 'draining' && node.busy === 0 && node.queue.length === 0) {
      this.removeDrainedApiNode(node.config.id);
    }
  }

  private sampleServiceTime(node: NodeRuntime): number {
    return this.rng.exp(node.config.serviceRate) * node.latencyFactor;
  }

  private recomputeNodeLatencyFactor(node: NodeRuntime): void {
    let factor = 1;
    for (const m of node.latencyMultipliers.values()) {
      factor *= m;
    }
    node.latencyFactor = factor;
  }

  // Scale credential-stuffing hashing penalty by the fraction of attacks slipping past WAF.
  private computeCredStuffingMultiplier(): number {
    const wafId = this.config.pipeline?.wafId;
    const wafNode = wafId ? this.nodes.get(wafId) : undefined;
    const wafActive = Boolean(
      wafNode && wafNode.status === 'ok' && this.defences.waf?.enabled,
    );
    const passThrough = wafActive
      ? 1 - Math.min(1, Math.max(0, this.defences.waf?.detectRate ?? 0))
      : 1;
    return 1 + 2.5 * passThrough;
  }

  private syncCredStuffingMultipliers(): void {
    const mult = this.computeCredStuffingMultiplier();
    for (const [faultId, fault] of this.activeFaults.entries()) {
      if (fault.kind !== 'cred-stuffing' || !fault.nodeId) continue;
      const target = this.nodes.get(fault.nodeId);
      if (!target) continue;
      target.latencyMultipliers.set(faultId, mult);
      this.recomputeNodeLatencyFactor(target);
    }
  }

  // ---------------------------------------------------------------------------
  // Load balancing & auto-scaling
  // ---------------------------------------------------------------------------

  private getActiveAcceptingApiNodes(): NodeRuntime[] {
    const out: NodeRuntime[] = [];
    for (const id of this.apiNodeIds) {
      const n = this.nodes.get(id);
      if (n && n.status === 'ok') out.push(n);
    }
    return out;
  }

  private pickApiNode(): NodeRuntime | undefined {
    const candidates = this.getActiveAcceptingApiNodes();
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1) return candidates[0];

    // Least in-flight (busy + queue), breaking ties round-robin.
    const startIdx = this.lbRoundRobin % candidates.length;
    this.lbRoundRobin = (this.lbRoundRobin + 1) >>> 0;
    let best = candidates[startIdx]!;
    let bestLoad = best.busy + best.queue.length;
    for (let offset = 1; offset < candidates.length; offset += 1) {
      const c = candidates[(startIdx + offset) % candidates.length]!;
      const load = c.busy + c.queue.length;
      if (load < bestLoad) {
        best = c;
        bestLoad = load;
      }
    }
    return best;
  }

  private spawnApiNode(spinUpS: number): void {
    const templateId = this.apiNodeIds[0];
    const template = templateId ? this.nodes.get(templateId) : undefined;
    const baseCfg = template?.config ?? {
      id: 'api-template',
      kind: 'api' as const,
      workers: 4,
      serviceRate: 50,
      queueCap: 40,
      timeoutS: 1.5,
    };

    const idx = this.nextDynamicApiIdx++;
    const id = `api-${idx}`;
    const nodeCfg: NodeConfig = {
      ...baseCfg,
      id,
      label: `API-${idx}`,
    };
    const runtime = this.createNodeRuntime(nodeCfg, true);
    runtime.status = spinUpS > 0 ? 'booting' : 'ok';
    this.nodes.set(id, runtime);
    this.apiNodeIds.push(id);

    if (spinUpS > 0) {
      this.logEvent('scaler', 'info', `Auto-scaler booting ${nodeCfg.label} (${spinUpS.toFixed(0)}s)`, id);
      this.schedule(this.nowS + spinUpS, () => {
        if (runtime.status === 'booting') {
          runtime.status = 'ok';
          this.logEvent('scaler', 'info', `${nodeCfg.label} online and accepting traffic`, id);
        }
      });
    } else {
      this.logEvent('scaler', 'info', `Added ${nodeCfg.label}`, id);
    }
  }

  private drainOneApiNode(): void {
    const active = this.getActiveAcceptingApiNodes();
    if (active.length <= 1) return;
    // Prefer draining a dynamic node with the lightest load.
    active.sort((a, b) => {
      if (a.dynamic !== b.dynamic) return a.dynamic ? -1 : 1;
      return a.busy + a.queue.length - (b.busy + b.queue.length);
    });
    const victim = active[0]!;
    victim.status = 'draining';
    this.logEvent('scaler', 'info', `Draining ${victim.config.label ?? victim.config.id} for scale-down`, victim.config.id);
    if (victim.busy === 0 && victim.queue.length === 0) {
      this.removeDrainedApiNode(victim.config.id);
    }
  }

  private removeDrainedApiNode(nodeId: string): void {
    const idx = this.apiNodeIds.indexOf(nodeId);
    if (idx !== -1) {
      this.apiNodeIds.splice(idx, 1);
    }
    const node = this.nodes.get(nodeId);
    this.nodes.delete(nodeId);
    this.logEvent('scaler', 'info', `${node?.config.label ?? nodeId} drained and removed`, nodeId);
  }

  // ---------------------------------------------------------------------------
  // Telemetry & periodic sample tick
  // ---------------------------------------------------------------------------

  private onSampleTick(): void {
    // Evaluate auto-scaler in pipeline mode
    if (this.config.mode === 'pipeline' && this.autoScaler && this.defences.autoScaler?.enabled) {
      const activeApis = this.getActiveAcceptingApiNodes();
      const bootingCount = this.apiNodeIds.reduce((acc, id) => {
        const n = this.nodes.get(id);
        return n && n.status === 'booting' ? acc + 1 : acc;
      }, 0);
      const currentFill =
        activeApis.length > 0
          ? activeApis.reduce((sum, n) => sum + this.computeQueueFill(n), 0) / activeApis.length
          : 1;
      this.apiQueueHistory.push({ timeS: this.nowS, fill: currentFill });
      const cutoff = this.nowS - Math.max(this.defences.autoScaler.downHoldS, 20);
      while (this.apiQueueHistory.length > 0 && this.apiQueueHistory[0]!.timeS < cutoff) {
        this.apiQueueHistory.shift();
      }
      const decision = this.autoScaler.evaluate(
        this.nowS,
        currentFill,
        activeApis.length,
        bootingCount,
      );
      if (decision === 'scale-up') {
        this.spawnApiNode(this.defences.autoScaler.spinUpS);
      } else if (decision === 'scale-down') {
        this.drainOneApiNode();
      }
    }

    // Saturation edge alerts (logged once per saturation episode)
    for (const node of this.nodes.values()) {
      const fill = this.computeQueueFill(node);
      if (fill >= 0.9 && !node.saturatedFlag) {
        node.saturatedFlag = true;
        this.logEvent('saturation', 'warn', `${node.config.label ?? node.config.id} saturated (${(fill * 100).toFixed(0)}% queue)`, node.config.id);
      } else if (fill < 0.5 && node.saturatedFlag) {
        node.saturatedFlag = false;
      }
    }

    const sample = this.buildMetricSample();
    this.history.push(sample);
    if (this.history.length > this.maxHistorySamples) {
      this.history.shift();
    }

    this.schedule(this.nowS + this.sampleIntervalS, () => this.onSampleTick());
  }

  private buildMetricSample(): MetricSample {
    const dt = Math.max(this.sampleIntervalS, this.nowS - this.lastSampleTimeS);
    const dArrivals = this.arrivalsTotal - this.lastSampleArrivals;
    const dSucceeded = this.succeededTotal - this.lastSampleSucceeded;
    const totalErrNow = this.failedTotal + this.rateLimitedTotal;
    const dErrors = totalErrNow - this.lastSampleErrors;

    this.lastSampleTimeS = this.nowS;
    this.lastSampleArrivals = this.arrivalsTotal;
    this.lastSampleSucceeded = this.succeededTotal;
    this.lastSampleErrors = totalErrNow;

    this.pruneGlobalWindows();
    const { p50, p95, p99 } = this.computePercentiles(
      this.globalLatencies,
      this.globalLatencyHead,
    );
    const errorRate = this.computeErrorRate(this.globalOutcomes, this.globalOutcomeHead);

    // Smooth frustration index from error rate & excess latency ratio
    const latencyRatio = Math.max(0, p95 / this.baselineP95Ms - 1);
    const instantFrustration = Math.max(0, Math.min(1, errorRate * 2.2 + latencyRatio * 0.2));
    this.frustration = this.frustration * 0.75 + instantFrustration * 0.25;

    let activeApiNodes = 0;
    let bootingApiNodes = 0;
    let drainingApiNodes = 0;
    for (const id of this.apiNodeIds) {
      const n = this.nodes.get(id);
      if (!n) continue;
      if (n.status === 'ok') activeApiNodes += 1;
      else if (n.status === 'booting') bootingApiNodes += 1;
      else if (n.status === 'draining') drainingApiNodes += 1;
    }

    const nodeSnapshots: NodeMetricsSnapshot[] = [];
    for (const node of this.nodes.values()) {
      this.pruneNodeWindows(node);
      const nodePerc = this.computePercentiles(node.recentLatencies, node.latencyHead);
      const nodeErr = this.computeErrorRate(node.recentOutcomes, node.outcomeHead);
      const breaker = this.breakers.get(node.config.id);
      const isCache = this.config.pipeline?.cacheId === node.config.id;
      nodeSnapshots.push({
        id: node.config.id,
        kind: node.config.kind,
        label: node.config.label ?? node.config.id,
        status: node.status,
        workers: node.config.workers,
        busy: node.busy,
        busyFraction: node.config.workers > 0 ? node.busy / node.config.workers : 0,
        queueLength: node.queue.length,
        queueCap: node.config.queueCap,
        queueFill: this.computeQueueFill(node),
        dropped503: node.dropped503,
        completed: node.completed,
        p95Ms: nodePerc.p95,
        errorRate: nodeErr,
        latencyFactor: node.latencyFactor,
        ...(isCache
          ? {
              cacheTtlRemainingS: Math.max(0, this.cacheExpiresAtS - this.nowS),
              cacheTtlS: this.cacheTtlS,
              cacheCoalescedWaiters: this.coalescedWaiters.filter((w) => !w.cancelled).length,
              cacheExpired: this.nowS >= this.cacheExpiresAtS,
            }
          : {}),
        ...(breaker && breaker.config.enabled
          ? {
              breakerState: breaker.getState(),
              breakerOpenRemainingS: breaker.openRemainingS(this.nowS),
            }
          : {}),
      });
    }

    const conservationDelta =
      this.arrivalsTotal -
      (this.succeededTotal + this.failedTotal + this.droppedTotal + this.inFlight);

    return {
      timeS: this.nowS,
      rps: dArrivals / dt,
      goodputRps: dSucceeded / dt,
      errorRps: dErrors / dt,
      p50Ms: p50,
      p95Ms: p95,
      p99Ms: p99,
      errorRate,
      arrivalsTotal: this.arrivalsTotal,
      legitArrivalsTotal: this.legitArrivalsTotal,
      maliciousArrivalsTotal: this.maliciousArrivalsTotal,
      succeededTotal: this.succeededTotal,
      failedTotal: this.failedTotal,
      droppedTotal: this.droppedTotal,
      rateLimitedTotal: this.rateLimitedTotal,
      blockedTotal: this.blockedTotal,
      timeoutTotal: this.timeoutTotal,
      serverErrorTotal: this.serverErrorTotal,
      inFlight: this.inFlight,
      totalAttempts: this.totalAttempts,
      dbQueriesTotal: this.dbQueriesTotal,
      cacheHitsTotal: this.cacheHitsTotal,
      cacheMissesTotal: this.cacheMissesTotal,
      cacheCoalescedTotal: this.cacheCoalescedTotal,
      conservationDelta,
      ...(this.tokenBucket && this.defences.rateLimiter?.enabled
        ? { rateLimiterFill: this.tokenBucket.fillRatio(this.nowS) }
        : {}),
      activeApiNodes,
      bootingApiNodes,
      drainingApiNodes,
      revenueLoss: this.revenueLoss,
      frustration: this.frustration,
      nodes: nodeSnapshots,
    };
  }

  private computeQueueFill(node: NodeRuntime): number {
    if (node.config.queueCap === 0) return node.busy >= node.config.workers ? 1 : 0;
    return Math.min(1, node.queue.length / node.config.queueCap);
  }

  private recordNodeTelemetry(node: NodeRuntime, ms: number, ok: boolean): void {
    node.recentLatencies.push({ timeS: this.nowS, ms });
    node.recentOutcomes.push({ timeS: this.nowS, ok });
  }

  private pruneGlobalWindows(): void {
    const cutoff = this.nowS - this.latencyWindowS;
    while (
      this.globalLatencyHead < this.globalLatencies.length &&
      this.globalLatencies[this.globalLatencyHead]!.timeS < cutoff
    ) {
      this.globalLatencyHead += 1;
    }
    if (this.globalLatencyHead > 512 && this.globalLatencyHead * 2 >= this.globalLatencies.length) {
      this.globalLatencies = this.globalLatencies.slice(this.globalLatencyHead);
      this.globalLatencyHead = 0;
    }

    while (
      this.globalOutcomeHead < this.globalOutcomes.length &&
      this.globalOutcomes[this.globalOutcomeHead]!.timeS < cutoff
    ) {
      this.globalOutcomeHead += 1;
    }
    if (this.globalOutcomeHead > 512 && this.globalOutcomeHead * 2 >= this.globalOutcomes.length) {
      this.globalOutcomes = this.globalOutcomes.slice(this.globalOutcomeHead);
      this.globalOutcomeHead = 0;
    }
  }

  private pruneNodeWindows(node: NodeRuntime): void {
    const cutoff = this.nowS - this.latencyWindowS;
    while (
      node.latencyHead < node.recentLatencies.length &&
      node.recentLatencies[node.latencyHead]!.timeS < cutoff
    ) {
      node.latencyHead += 1;
    }
    if (node.latencyHead > 256 && node.latencyHead * 2 >= node.recentLatencies.length) {
      node.recentLatencies = node.recentLatencies.slice(node.latencyHead);
      node.latencyHead = 0;
    }

    while (
      node.outcomeHead < node.recentOutcomes.length &&
      node.recentOutcomes[node.outcomeHead]!.timeS < cutoff
    ) {
      node.outcomeHead += 1;
    }
    if (node.outcomeHead > 256 && node.outcomeHead * 2 >= node.recentOutcomes.length) {
      node.recentOutcomes = node.recentOutcomes.slice(node.outcomeHead);
      node.outcomeHead = 0;
    }
  }

  private computePercentiles(
    list: readonly WindowLatencySample[],
    head: number,
  ): { p50: number; p95: number; p99: number } {
    const len = list.length - head;
    if (len <= 0) return { p50: 0, p95: 0, p99: 0 };
    const values = new Array<number>(len);
    for (let i = 0; i < len; i += 1) {
      values[i] = list[head + i]!.ms;
    }
    values.sort((a, b) => a - b);
    const pick = (q: number) => values[Math.min(len - 1, Math.floor(q * len))] ?? 0;
    return { p50: pick(0.5), p95: pick(0.95), p99: pick(0.99) };
  }

  private computeErrorRate(list: readonly WindowOutcomeSample[], head: number): number {
    const len = list.length - head;
    if (len <= 0) return 0;
    let fails = 0;
    for (let i = head; i < list.length; i += 1) {
      if (!list[i]!.ok) fails += 1;
    }
    return fails / len;
  }

  // ---------------------------------------------------------------------------
  // Analytical time-weighted integration
  // ---------------------------------------------------------------------------

  private accumulateArea(nextTimeS: number): void {
    if (nextTimeS <= this.lastAreaTimeS) return;
    if (nextTimeS > this.analyticalWarmupS) {
      const start = Math.max(this.lastAreaTimeS, this.analyticalWarmupS);
      const dt = nextTimeS - start;
      if (dt > 0) {
        const count =
          this.config.mode === 'single-node'
            ? this.getSingleNodeOccupancy()
            : this.inFlight;
        this.areaSystemCount += dt * count;
      }
    }
    this.lastAreaTimeS = nextTimeS;
  }

  private getSingleNodeOccupancy(): number {
    const primaryId = this.config.primaryNodeId ?? this.config.nodes[0]!.id;
    const node = this.nodes.get(primaryId);
    return node ? node.busy + node.queue.length : 0;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private syncDefencesObjects(nowS: number): void {
    if (this.defences.rateLimiter) {
      if (this.tokenBucket) {
        this.tokenBucket.updateConfig(this.defences.rateLimiter, nowS);
      } else {
        this.tokenBucket = new TokenBucket(this.defences.rateLimiter, nowS);
      }
    } else {
      this.tokenBucket = undefined;
    }

    const activeBreakerIds = new Set<string>();
    for (const cbCfg of this.defences.circuitBreakers ?? []) {
      activeBreakerIds.add(cbCfg.targetNodeId);
      const existing = this.breakers.get(cbCfg.targetNodeId);
      if (existing) {
        existing.updateConfig(cbCfg);
      } else {
        this.breakers.set(cbCfg.targetNodeId, new CircuitBreaker(cbCfg));
      }
    }
    for (const id of [...this.breakers.keys()]) {
      if (!activeBreakerIds.has(id)) {
        this.breakers.delete(id);
      }
    }

    if (this.defences.autoScaler) {
      if (this.autoScaler) {
        this.autoScaler.updateConfig(this.defences.autoScaler);
      } else {
        this.autoScaler = new AutoScaler(this.defences.autoScaler);
      }
    } else {
      this.autoScaler = undefined;
    }
  }

  private logBreakerTransition(
    nodeId: string,
    transition: { from: string; to: string; reason: string },
  ): void {
    const severity = transition.to === 'OPEN' ? 'critical' : transition.to === 'HALF_OPEN' ? 'warn' : 'info';
    this.logEvent(
      'breaker',
      severity,
      `Circuit breaker [${nodeId}] ${transition.from} -> ${transition.to}: ${transition.reason}`,
      nodeId,
    );
  }

  private logEvent(
    category: SimEventCategory,
    severity: 'info' | 'warn' | 'critical',
    message: string,
    nodeId?: string,
  ): void {
    this.eventLog.push({
      seq: this.nextSeq++,
      timeS: this.nowS,
      category,
      severity,
      ...(nodeId !== undefined ? { nodeId } : {}),
      message,
    });
    if (this.eventLog.length > MAX_EVENT_LOG) {
      this.eventLog.shift();
    }
  }

  private emitVisualPacket(
    fromNodeId: string,
    toNodeId: string,
    outcome: RequestOutcome | 'inflight',
    malicious: boolean,
    isRetry: boolean,
    coalesced?: boolean,
  ): void {
    if (this.visualPackets.length >= MAX_VISUAL_PACKETS) return;
    this.visualPackets.push({
      seq: this.nextSeq,
      timeS: this.nowS,
      fromNodeId,
      toNodeId,
      outcome,
      malicious,
      isRetry,
      ...(coalesced ? { coalesced } : {}),
    });
  }

  private schedule(timeS: number, run: () => void): void {
    const safeTime = timeS < this.nowS ? this.nowS : timeS;
    this.heap.push({ timeS: safeTime, seq: this.nextSeq++, run });
  }

  private createNodeRuntime(cfg: NodeConfig, dynamic: boolean): NodeRuntime {
    return {
      config: { ...cfg },
      status: 'ok',
      busy: 0,
      queue: [],
      dropped503: 0,
      completed: 0,
      errors: 0,
      latencyFactor: 1,
      recentLatencies: [],
      latencyHead: 0,
      recentOutcomes: [],
      outcomeHead: 0,
      saturatedFlag: false,
      dynamic,
      crashCount: 0,
      latencyMultipliers: new Map(),
    };
  }

  private estimateBaselineP95Ms(): number {
    const sumMs = this.config.nodes.reduce((acc, n) => acc + 1000 / n.serviceRate, 0);
    return Math.max(10, sumMs);
  }

  private cloneDefences(d: Defences): Defences {
    return {
      ...(d.rateLimiter ? { rateLimiter: { ...d.rateLimiter } } : {}),
      ...(d.circuitBreakers
        ? { circuitBreakers: d.circuitBreakers.map((cb: CircuitBreakerConfig) => ({ ...cb })) }
        : {}),
      ...(d.autoScaler ? { autoScaler: { ...(d.autoScaler as AutoScalerConfig) } } : {}),
      ...(d.waf ? { waf: { ...d.waf } } : {}),
      retry: { ...d.retry },
      ...(d.cacheCoalescing !== undefined ? { cacheCoalescing: d.cacheCoalescing } : {}),
    };
  }

  private cloneConfig(c: SimConfig): SimConfig {
    return {
      ...c,
      nodes: c.nodes.map((n) => ({ ...n })),
      ...(c.pipeline
        ? {
            pipeline: {
              ...c.pipeline,
              apiNodeIds: [...c.pipeline.apiNodeIds],
              ...(c.pipeline.cache ? { cache: { ...c.pipeline.cache } } : {}),
            },
          }
        : {}),
      arrivals: c.arrivals.map((a) => ({ ...a })),
      defences: this.cloneDefences(c.defences),
    };
  }
}
