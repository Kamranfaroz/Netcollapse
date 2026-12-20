export type NodeKind =
  | 'source'
  | 'dns'
  | 'waf'
  | 'encryption'
  | 'lb'
  | 'api'
  | 'cache'
  | 'db'
  | 'server'
  | 'external';

export interface NodeConfig {
  id: string;
  kind: NodeKind;
  label?: string;
  /** Number of parallel workers/threads executing requests on this node. */
  workers: number;
  /** Service rate mu per worker (requests per second). */
  serviceRate: number;
  /** Maximum requests allowed waiting in queue before returning 503. */
  queueCap: number;
  /** Per-request timeout deadline in seconds. */
  timeoutS: number;
  /** Optional synthetic per-attempt failure probability [0, 1] (e.g. flaky upstream). */
  failRate?: number;
}

export type RetryPolicy = 'none' | 'blind' | 'backoff';

export interface RateLimiterConfig {
  enabled: boolean;
  ratePerS: number;
  burst: number;
}

export interface CircuitBreakerConfig {
  enabled: boolean;
  targetNodeId: string;
  windowS: number;
  errorRate: number;
  minRequests: number;
  openS: number;
  probes: number;
}

export interface AutoScalerConfig {
  enabled: boolean;
  minNodes: number;
  maxNodes: number;
  upAbove: number;
  downBelow: number;
  upHoldS: number;
  downHoldS: number;
  spinUpS: number;
  cooldownS: number;
}

export interface WafConfig {
  enabled: boolean;
  detectRate: number;
}

export interface RetryConfig {
  policy: RetryPolicy;
  maxRetries: number;
  baseS: number;
}

export interface CacheConfig {
  ttlS: number;
  /** Probability a request hits the hot key when the cache entry is fresh. */
  hotKeyHitRate: number;
  coalescing: boolean;
}

export interface Defences {
  rateLimiter?: RateLimiterConfig;
  circuitBreakers?: CircuitBreakerConfig[];
  autoScaler?: AutoScalerConfig;
  waf?: WafConfig;
  retry: RetryConfig;
  cacheCoalescing?: boolean;
}

export interface ArrivalSegment {
  startS: number;
  ratePerS: number;
  maliciousRatePerS?: number;
}

export type EngineMode = 'single-node' | 'pipeline';

export interface PipelineTopology {
  dnsId?: string;
  wafId?: string;
  tlsId?: string;
  lbId?: string;
  apiNodeIds: string[];
  cacheId?: string;
  dbId?: string;
  serverId?: string;
  externalId?: string;
  /** Probability [0, 1] an API request invokes the backend server node. */
  serverCallProb?: number;
  /** Probability [0, 1] an API request invokes the external dependency. */
  externalCallProb?: number;
  /** Probability [0, 1] an API request checks cache/DB. */
  cacheCallProb?: number;
  /** Hot-key cache TTL and hit rate. */
  cache?: Omit<CacheConfig, 'coalescing'>;
}

export interface SimConfig {
  id: string;
  mode: EngineMode;
  seed: number | string;
  nodes: NodeConfig[];
  /** Node ID for single-node analytical mode. */
  primaryNodeId?: string;
  /** Topology wiring for multi-hop pipeline mode. */
  pipeline?: PipelineTopology;
  arrivals: ArrivalSegment[];
  defences: Defences;
  /** Metric sampling interval in simulated seconds (default 0.5). */
  sampleIntervalS?: number;
  /** Rolling window for p50/p95/p99 latency in seconds (default 5.0). */
  latencyWindowS?: number;
  /** Maximum metric samples kept in ring history (default 240). */
  maxHistorySamples?: number;
  /** Revenue value lost per failed or rate-limited legitimate request (default 12). */
  revenuePerRequest?: number;
  /** Baseline healthy p95 latency in ms (computed automatically if omitted). */
  baselineP95Ms?: number;
  /** Discard arrivals completing before this time for analytical stats. */
  analyticalWarmupS?: number;
}

export type RequestOutcome = 'success' | '429' | '503' | 'timeout' | 'blocked';

export type BreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export type SimEventCategory =
  | 'injection'
  | 'breaker'
  | 'scaler'
  | 'cache'
  | 'saturation'
  | 'config'
  | 'system';

export interface SimEventLogEntry {
  seq: number;
  timeS: number;
  category: SimEventCategory;
  severity: 'info' | 'warn' | 'critical';
  nodeId?: string;
  message: string;
}

export type NodeRuntimeStatus = 'ok' | 'booting' | 'draining' | 'crashed';

export interface NodeMetricsSnapshot {
  id: string;
  kind: NodeKind;
  label: string;
  status: NodeRuntimeStatus;
  workers: number;
  busy: number;
  busyFraction: number;
  queueLength: number;
  queueCap: number;
  queueFill: number;
  dropped503: number;
  completed: number;
  p95Ms: number;
  errorRate: number;
  latencyFactor: number;
  /** Cache-specific live TTL remaining ratio [0, 1]. */
  cacheTtlRemainingS?: number;
  cacheTtlS?: number;
  cacheCoalescedWaiters?: number;
  cacheExpired?: boolean;
  /** Circuit breaker state guarding this node, if configured. */
  breakerState?: BreakerState;
  breakerOpenRemainingS?: number;
}

export interface MetricSample {
  timeS: number;
  rps: number;
  goodputRps: number;
  errorRps: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  errorRate: number;
  /** Cumulative counters since t = 0. */
  arrivalsTotal: number;
  legitArrivalsTotal: number;
  maliciousArrivalsTotal: number;
  succeededTotal: number;
  failedTotal: number;
  droppedTotal: number;
  rateLimitedTotal: number;
  blockedTotal: number;
  timeoutTotal: number;
  serverErrorTotal: number;
  inFlight: number;
  totalAttempts: number;
  dbQueriesTotal: number;
  cacheHitsTotal: number;
  cacheMissesTotal: number;
  cacheCoalescedTotal: number;
  /** Exact conservation check: arrivals - (succeeded + failed + dropped + inFlight). Must always be 0. */
  conservationDelta: number;
  /** Token bucket fill ratio [0, 1] if enabled. */
  rateLimiterFill?: number;
  /** Active (non-draining) API node count. */
  activeApiNodes: number;
  /** Booting API node count. */
  bootingApiNodes: number;
  /** Draining API node count. */
  drainingApiNodes: number;
  /** Estimated cumulative revenue loss in USD. */
  revenueLoss: number;
  /** Smoothed user frustration index [0, 1]. */
  frustration: number;
  nodes: NodeMetricsSnapshot[];
}

export interface VisualPacketEvent {
  seq: number;
  timeS: number;
  fromNodeId: string;
  toNodeId: string;
  outcome: RequestOutcome | 'inflight';
  malicious: boolean;
  isRetry: boolean;
  coalesced?: boolean;
}

export interface AnalyticalStats {
  warmupS: number;
  elapsedAfterWarmupS: number;
  completedCount: number;
  /** Effective throughput lambda (completed / elapsed). */
  throughput: number;
  /** Time-averaged number of requests in system (L). */
  meanInSystem: number;
  /** Sample mean sojourn time in system in seconds (W). */
  meanSojournS: number;
  /** Ratio |L - lambda * W| / max(L, 1e-9). */
  littlesLawRelError: number;
}

export interface ActiveFault {
  id: number;
  kind: 'ddos' | 'latency' | 'crash' | 'retry-storm' | 'cred-stuffing';
  nodeId?: string;
  startedAtS: number;
  endsAtS: number;
  magnitude: number;
}

export type DefencesPatch = Partial<Omit<Defences, 'retry'>> & {
  retry?: Partial<RetryConfig>;
};
