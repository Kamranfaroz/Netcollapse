import { SimConfigError } from './prng';
import type { Defences, NodeConfig, SimConfig } from './types';
import { validateSimConfig } from './validate';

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

export function createMessagingAppPreset(seed: number | string = 42): SimConfig {
  const nodes: NodeConfig[] = [
    { id: 'dns', kind: 'dns', label: 'DNS', workers: 8, serviceRate: 400, queueCap: 200, timeoutS: 1.0 },
    { id: 'waf', kind: 'waf', label: 'WAF', workers: 8, serviceRate: 300, queueCap: 300, timeoutS: 1.0 },
    { id: 'tls', kind: 'encryption', label: 'TLS Crypto', workers: 6, serviceRate: 220, queueCap: 160, timeoutS: 1.0 },
    { id: 'lb', kind: 'lb', label: 'LB', workers: 8, serviceRate: 500, queueCap: 400, timeoutS: 1.0 },
    { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 55, queueCap: 40, timeoutS: 1.5 },
    { id: 'api-2', kind: 'api', label: 'API-2', workers: 4, serviceRate: 55, queueCap: 40, timeoutS: 1.5 },
    { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 420, queueCap: 150, timeoutS: 0.5 },
    { id: 'server', kind: 'server', label: 'Msg Broker', workers: 6, serviceRate: 30, queueCap: 40, timeoutS: 1.8 },
    { id: 'db', kind: 'db', label: 'DB', workers: 4, serviceRate: 28, queueCap: 40, timeoutS: 1.5 },
  ];

  return {
    id: 'messaging-app',
    mode: 'pipeline',
    seed,
    nodes,
    pipeline: {
      dnsId: 'dns',
      wafId: 'waf',
      tlsId: 'tls',
      lbId: 'lb',
      apiNodeIds: ['api-1', 'api-2'],
      cacheId: 'cache',
      dbId: 'db',
      serverId: 'server',
      cacheCallProb: 1.0,
      serverCallProb: 0.65,
      externalCallProb: 0,
      cache: { ttlS: 15, hotKeyHitRate: 0.85 },
    },
    arrivals: [{ startS: 0, ratePerS: 45 }],
    defences: {
      ...createDefaultDefences(),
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
          targetNodeId: 'server',
          windowS: 5,
          errorRate: 0.4,
          minRequests: 8,
          openS: 6,
          probes: 3,
        },
      ],
    },
    sampleIntervalS: 0.5,
    latencyWindowS: 5,
    maxHistorySamples: 240,
    revenuePerRequest: 10,
    baselineP95Ms: 150,
  };
}

export function createUniversityPortalPreset(seed: number | string = 42): SimConfig {
  const nodes: NodeConfig[] = [
    { id: 'waf', kind: 'waf', label: 'WAF', workers: 8, serviceRate: 300, queueCap: 300, timeoutS: 1.0 },
    { id: 'tls', kind: 'encryption', label: 'Auth TLS', workers: 6, serviceRate: 240, queueCap: 160, timeoutS: 1.0 },
    { id: 'lb', kind: 'lb', label: 'LB', workers: 8, serviceRate: 480, queueCap: 350, timeoutS: 1.0 },
    { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 50, queueCap: 40, timeoutS: 1.5 },
    { id: 'api-2', kind: 'api', label: 'API-2', workers: 4, serviceRate: 50, queueCap: 40, timeoutS: 1.5 },
    { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 400, queueCap: 150, timeoutS: 0.5 },
    { id: 'server', kind: 'server', label: 'Reg Server', workers: 4, serviceRate: 28, queueCap: 36, timeoutS: 1.8 },
    { id: 'db', kind: 'db', label: 'DB', workers: 4, serviceRate: 24, queueCap: 36, timeoutS: 1.5 },
  ];

  return {
    id: 'university-portal',
    mode: 'pipeline',
    seed,
    nodes,
    pipeline: {
      wafId: 'waf',
      tlsId: 'tls',
      lbId: 'lb',
      apiNodeIds: ['api-1', 'api-2'],
      cacheId: 'cache',
      dbId: 'db',
      serverId: 'server',
      cacheCallProb: 1.0,
      serverCallProb: 0.55,
      externalCallProb: 0,
      cache: { ttlS: 14, hotKeyHitRate: 0.88 },
    },
    arrivals: [{ startS: 0, ratePerS: 42 }],
    defences: {
      ...createDefaultDefences(),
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
          targetNodeId: 'server',
          windowS: 5,
          errorRate: 0.4,
          minRequests: 8,
          openS: 6,
          probes: 3,
        },
      ],
    },
    sampleIntervalS: 0.5,
    latencyWindowS: 5,
    maxHistorySamples: 240,
    revenuePerRequest: 12,
    baselineP95Ms: 145,
  };
}

export function createCustomArchitectPreset(seed: number | string = 42): SimConfig {
  const nodes: NodeConfig[] = [
    { id: 'lb', kind: 'lb', label: 'LB', workers: 6, serviceRate: 450, queueCap: 250, timeoutS: 1.0 },
    { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 50, queueCap: 40, timeoutS: 1.5 },
    { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 400, queueCap: 150, timeoutS: 0.5 },
    { id: 'db', kind: 'db', label: 'DB', workers: 4, serviceRate: 25, queueCap: 40, timeoutS: 1.5 },
  ];
  return buildCustomSimConfig(nodes, seed, 40, createDefaultDefences());
}

export function buildCustomSimConfig(
  nodes: NodeConfig[],
  seed: number | string,
  baseRate: number,
  defences: Defences,
): SimConfig {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    throw new SimConfigError('nodes', 'Custom topology requires at least one node');
  }

  const clonedNodes = nodes.map((n) => ({ ...n }));
  const nodeIds = new Set(clonedNodes.map((n) => n.id));
  const apiNodeIds = clonedNodes.filter((n) => n.kind === 'api').map((n) => n.id);
  if (apiNodeIds.length === 0) {
    throw new SimConfigError('pipeline.apiNodeIds', 'Custom topology requires at least one API node');
  }

  const dnsId = clonedNodes.find((n) => n.kind === 'dns')?.id;
  const wafId = clonedNodes.find((n) => n.kind === 'waf')?.id;
  const tlsId = clonedNodes.find((n) => n.kind === 'encryption')?.id;
  const lbId = clonedNodes.find((n) => n.kind === 'lb')?.id;
  const cacheId = clonedNodes.find((n) => n.kind === 'cache')?.id;
  const dbId = clonedNodes.find((n) => n.kind === 'db')?.id;
  const serverId = clonedNodes.find((n) => n.kind === 'server')?.id;
  const externalId = clonedNodes.find((n) => n.kind === 'external')?.id;

  const filteredDefences: Defences = {
    ...defences,
    retry: { ...defences.retry },
    ...(defences.rateLimiter ? { rateLimiter: { ...defences.rateLimiter } } : {}),
    ...(defences.waf ? { waf: { ...defences.waf } } : {}),
    ...(defences.autoScaler ? { autoScaler: { ...defences.autoScaler } } : {}),
    circuitBreakers: (defences.circuitBreakers ?? [])
      .filter((cb) => nodeIds.has(cb.targetNodeId))
      .map((cb) => ({ ...cb })),
  };

  const hasDataTier = cacheId !== undefined || dbId !== undefined;
  const config: SimConfig = {
    id: 'custom-architect',
    mode: 'pipeline',
    seed,
    nodes: clonedNodes,
    pipeline: {
      ...(dnsId !== undefined ? { dnsId } : {}),
      ...(wafId !== undefined ? { wafId } : {}),
      ...(tlsId !== undefined ? { tlsId } : {}),
      ...(lbId !== undefined ? { lbId } : {}),
      apiNodeIds,
      ...(cacheId !== undefined ? { cacheId } : {}),
      ...(dbId !== undefined ? { dbId } : {}),
      ...(serverId !== undefined ? { serverId } : {}),
      ...(externalId !== undefined ? { externalId } : {}),
      cacheCallProb: hasDataTier ? 1.0 : 0,
      serverCallProb: serverId !== undefined ? 0.6 : 0,
      externalCallProb: externalId !== undefined ? 0.5 : 0,
      ...(cacheId !== undefined ? { cache: { ttlS: 15, hotKeyHitRate: 0.85 } } : {}),
    },
    arrivals: [{ startS: 0, ratePerS: baseRate }],
    defences: filteredDefences,
    sampleIntervalS: 0.5,
    latencyWindowS: 5,
    maxHistorySamples: 240,
    revenuePerRequest: 15,
    baselineP95Ms: 140,
  };

  validateSimConfig(config);
  return config;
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
