import type { Defences, NodeConfig, SimConfig } from './types';

export function createDefaultDefences(): Defences {
  return {
    rateLimiter: { enabled: false, ratePerS: 120, burst: 30 },
    circuitBreakers: [
      {
        enabled: false,
        targetNodeId: 'db',
        windowS: 5,
        errorRate: 0.4,
        minRequests: 10,
        openS: 6,
        probes: 3,
      },
      {
        enabled: false,
        targetNodeId: 'external',
        windowS: 5,
        errorRate: 0.4,
        minRequests: 8,
        openS: 6,
        probes: 3,
      },
    ],
    autoScaler: {
      enabled: false,
      minNodes: 1,
      maxNodes: 6,
      upAbove: 0.65,
      downBelow: 0.15,
      upHoldS: 5,
      downHoldS: 20,
      spinUpS: 4,
      cooldownS: 8,
    },
    waf: { enabled: false, detectRate: 0.92 },
    retry: { policy: 'none', maxRetries: 2, baseS: 0.1 },
    cacheCoalescing: false,
  };
}

export function createEcommerceCheckoutPreset(seed: number | string = 42): SimConfig {
  const nodes: NodeConfig[] = [
    { id: 'dns', kind: 'dns', label: 'DNS', workers: 8, serviceRate: 400, queueCap: 200, timeoutS: 1.0 },
    { id: 'waf', kind: 'waf', label: 'WAF', workers: 8, serviceRate: 300, queueCap: 300, timeoutS: 1.0 },
    { id: 'lb', kind: 'lb', label: 'LB', workers: 8, serviceRate: 500, queueCap: 400, timeoutS: 1.0 },
    { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 50, queueCap: 40, timeoutS: 1.5 },
    { id: 'api-2', kind: 'api', label: 'API-2', workers: 4, serviceRate: 50, queueCap: 40, timeoutS: 1.5 },
    { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 400, queueCap: 150, timeoutS: 0.5 },
    { id: 'db', kind: 'db', label: 'DB', workers: 4, serviceRate: 25, queueCap: 40, timeoutS: 1.5 },
    { id: 'external', kind: 'external', label: 'Payment', workers: 6, serviceRate: 20, queueCap: 40, timeoutS: 2.0 },
  ];

  return {
    id: 'ecommerce-checkout',
    mode: 'pipeline',
    seed,
    nodes,
    pipeline: {
      dnsId: 'dns',
      wafId: 'waf',
      lbId: 'lb',
      apiNodeIds: ['api-1', 'api-2'],
      cacheId: 'cache',
      dbId: 'db',
      externalId: 'external',
      cacheCallProb: 1.0,
      externalCallProb: 0.5,
      cache: { ttlS: 15, hotKeyHitRate: 0.85 },
    },
    arrivals: [{ startS: 0, ratePerS: 40 }],
    defences: createDefaultDefences(),
    sampleIntervalS: 0.5,
    latencyWindowS: 5,
    maxHistorySamples: 240,
    revenuePerRequest: 15,
    baselineP95Ms: 140,
  };
}

export function createPaymentGatewayPreset(seed: number | string = 42): SimConfig {
  const nodes: NodeConfig[] = [
    { id: 'lb', kind: 'lb', label: 'LB', workers: 6, serviceRate: 450, queueCap: 250, timeoutS: 1.0 },
    { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 45, queueCap: 35, timeoutS: 1.0 },
    { id: 'api-2', kind: 'api', label: 'API-2', workers: 4, serviceRate: 45, queueCap: 35, timeoutS: 1.0 },
    { id: 'external', kind: 'external', label: 'Payment API', workers: 6, serviceRate: 20, queueCap: 30, timeoutS: 5.0 },
  ];

  return {
    id: 'payment-gateway',
    mode: 'pipeline',
    seed,
    nodes,
    pipeline: {
      lbId: 'lb',
      apiNodeIds: ['api-1', 'api-2'],
      externalId: 'external',
      externalCallProb: 1.0,
      cacheCallProb: 0,
    },
    arrivals: [{ startS: 0, ratePerS: 35 }],
    defences: {
      rateLimiter: { enabled: false, ratePerS: 80, burst: 20 },
      circuitBreakers: [
        {
          enabled: false,
          targetNodeId: 'external',
          windowS: 4,
          errorRate: 0.4,
          minRequests: 6,
          openS: 5,
          probes: 3,
        },
      ],
      autoScaler: {
        enabled: false,
        minNodes: 1,
        maxNodes: 6,
        upAbove: 0.65,
        downBelow: 0.15,
        upHoldS: 5,
        downHoldS: 20,
        spinUpS: 4,
        cooldownS: 8,
      },
      retry: { policy: 'none', maxRetries: 2, baseS: 0.1 },
    },
    sampleIntervalS: 0.5,
    latencyWindowS: 5,
    maxHistorySamples: 240,
    revenuePerRequest: 25,
    baselineP95Ms: 120,
  };
}

export function createReadHeavyCatalogPreset(seed: number | string = 42): SimConfig {
  const nodes: NodeConfig[] = [
    { id: 'lb', kind: 'lb', label: 'LB', workers: 6, serviceRate: 500, queueCap: 300, timeoutS: 1.0 },
    { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 80, queueCap: 40, timeoutS: 1.5 },
    { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 450, queueCap: 150, timeoutS: 0.5 },
    { id: 'db', kind: 'db', label: 'DB', workers: 2, serviceRate: 20, queueCap: 30, timeoutS: 2.0 },
  ];

  return {
    id: 'read-heavy-catalog',
    mode: 'pipeline',
    seed,
    nodes,
    pipeline: {
      lbId: 'lb',
      apiNodeIds: ['api-1'],
      cacheId: 'cache',
      dbId: 'db',
      cacheCallProb: 1.0,
      externalCallProb: 0,
      cache: { ttlS: 12, hotKeyHitRate: 0.95 },
    },
    arrivals: [{ startS: 0, ratePerS: 60 }],
    defences: {
      rateLimiter: { enabled: false, ratePerS: 100, burst: 25 },
      circuitBreakers: [
        {
          enabled: false,
          targetNodeId: 'db',
          windowS: 4,
          errorRate: 0.5,
          minRequests: 8,
          openS: 5,
          probes: 3,
        },
      ],
      autoScaler: {
        enabled: false,
        minNodes: 1,
        maxNodes: 4,
        upAbove: 0.65,
        downBelow: 0.15,
        upHoldS: 5,
        downHoldS: 20,
        spinUpS: 3,
        cooldownS: 6,
      },
      retry: { policy: 'none', maxRetries: 2, baseS: 0.08 },
      cacheCoalescing: false,
    },
    sampleIntervalS: 0.5,
    latencyWindowS: 5,
    maxHistorySamples: 240,
    revenuePerRequest: 4,
    baselineP95Ms: 60,
  };
}

export interface SingleNodePresetOptions {
  seed: number | string;
  arrivalRate: number;
  serviceRate: number;
  workers?: number;
  queueCap?: number;
  timeoutS?: number;
  failRate?: number;
  warmupS?: number;
  defences?: Defences;
}

export function createSingleNodePreset(opts: SingleNodePresetOptions): SimConfig {
  return {
    id: 'single-node',
    mode: 'single-node',
    seed: opts.seed,
    primaryNodeId: 'server',
    nodes: [
      {
        id: 'server',
        kind: 'api',
        label: 'Server',
        workers: opts.workers ?? 1,
        serviceRate: opts.serviceRate,
        queueCap: opts.queueCap ?? 100_000,
        timeoutS: opts.timeoutS ?? 10_000,
        failRate: opts.failRate,
      },
    ],
    arrivals: [{ startS: 0, ratePerS: opts.arrivalRate }],
    defences: opts.defences ?? { retry: { policy: 'none', maxRetries: 0, baseS: 0 } },
    sampleIntervalS: 0.5,
    latencyWindowS: 5,
    maxHistorySamples: 240,
    analyticalWarmupS: opts.warmupS ?? 0,
    baselineP95Ms: (3 / opts.serviceRate) * 1000,
  };
}
