import { normalizeSeed, SimConfigError } from './prng';
import type {
  CircuitBreakerConfig,
  Defences,
  NodeConfig,
  RateLimiterConfig,
  RetryConfig,
  SimConfig,
  WafConfig,
  AutoScalerConfig,
} from './types';

function assertFinite(field: string, value: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SimConfigError(field, `Expected finite number, got ${String(value)}`);
  }
}

function assertPositive(field: string, value: number): void {
  assertFinite(field, value);
  if (value <= 0) {
    throw new SimConfigError(field, `Expected value > 0, got ${value}`);
  }
}

function assertNonNegative(field: string, value: number): void {
  assertFinite(field, value);
  if (value < 0) {
    throw new SimConfigError(field, `Expected value >= 0, got ${value}`);
  }
}

function assertIntRange(field: string, value: number, min: number, max: number): void {
  assertFinite(field, value);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new SimConfigError(field, `Expected integer in [${min}, ${max}], got ${value}`);
  }
}

function assertProbability(field: string, value: number): void {
  assertFinite(field, value);
  if (value < 0 || value > 1) {
    throw new SimConfigError(field, `Expected probability in [0, 1], got ${value}`);
  }
}

export function validateNodeConfig(node: NodeConfig, indexLabel: string): void {
  if (!node.id || node.id.trim().length === 0) {
    throw new SimConfigError(`${indexLabel}.id`, 'Node id must be non-empty');
  }
  assertIntRange(`${node.id}.workers`, node.workers, 1, 1024);
  assertPositive(`${node.id}.serviceRate`, node.serviceRate);
  assertIntRange(`${node.id}.queueCap`, node.queueCap, 0, 1_000_000);
  assertPositive(`${node.id}.timeoutS`, node.timeoutS);
  if (node.failRate !== undefined) {
    assertProbability(`${node.id}.failRate`, node.failRate);
  }
}

export function validateRateLimiter(rl: RateLimiterConfig): void {
  assertPositive('defences.rateLimiter.ratePerS', rl.ratePerS);
  assertPositive('defences.rateLimiter.burst', rl.burst);
}

export function validateCircuitBreaker(cb: CircuitBreakerConfig, nodeIds: ReadonlySet<string>): void {
  if (!cb.targetNodeId || !nodeIds.has(cb.targetNodeId)) {
    throw new SimConfigError(
      'defences.circuitBreakers.targetNodeId',
      `Unknown target node "${cb.targetNodeId}"`,
    );
  }
  assertPositive(`circuitBreaker[${cb.targetNodeId}].windowS`, cb.windowS);
  assertProbability(`circuitBreaker[${cb.targetNodeId}].errorRate`, cb.errorRate);
  assertIntRange(`circuitBreaker[${cb.targetNodeId}].minRequests`, cb.minRequests, 1, 100_000);
  assertPositive(`circuitBreaker[${cb.targetNodeId}].openS`, cb.openS);
  assertIntRange(`circuitBreaker[${cb.targetNodeId}].probes`, cb.probes, 1, 100);
}

export function validateAutoScaler(as: AutoScalerConfig): void {
  assertIntRange('defences.autoScaler.minNodes', as.minNodes, 1, 32);
  assertIntRange('defences.autoScaler.maxNodes', as.maxNodes, as.minNodes, 32);
  assertProbability('defences.autoScaler.downBelow', as.downBelow);
  assertProbability('defences.autoScaler.upAbove', as.upAbove);
  if (as.downBelow >= as.upAbove) {
    throw new SimConfigError(
      'defences.autoScaler',
      `downBelow (${as.downBelow}) must be strictly less than upAbove (${as.upAbove})`,
    );
  }
  assertNonNegative('defences.autoScaler.upHoldS', as.upHoldS);
  assertNonNegative('defences.autoScaler.downHoldS', as.downHoldS);
  assertNonNegative('defences.autoScaler.spinUpS', as.spinUpS);
  assertNonNegative('defences.autoScaler.cooldownS', as.cooldownS);
}

export function validateWaf(waf: WafConfig): void {
  assertProbability('defences.waf.detectRate', waf.detectRate);
}

export function validateRetry(retry: RetryConfig): void {
  if (retry.policy !== 'none' && retry.policy !== 'blind' && retry.policy !== 'backoff') {
    throw new SimConfigError('defences.retry.policy', `Unknown retry policy "${String(retry.policy)}"`);
  }
  assertIntRange('defences.retry.maxRetries', retry.maxRetries, 0, 20);
  assertNonNegative('defences.retry.baseS', retry.baseS);
}

export function validateDefences(defences: Defences, nodeIds: ReadonlySet<string>): void {
  validateRetry(defences.retry);
  if (defences.rateLimiter) validateRateLimiter(defences.rateLimiter);
  if (defences.waf) validateWaf(defences.waf);
  if (defences.autoScaler) validateAutoScaler(defences.autoScaler);
  if (defences.circuitBreakers) {
    const seen = new Set<string>();
    for (const cb of defences.circuitBreakers) {
      validateCircuitBreaker(cb, nodeIds);
      if (seen.has(cb.targetNodeId)) {
        throw new SimConfigError(
          'defences.circuitBreakers',
          `Duplicate circuit breaker for node "${cb.targetNodeId}"`,
        );
      }
      seen.add(cb.targetNodeId);
    }
  }
}

export function validateSimConfig(config: SimConfig): void {
  if (!config || typeof config !== 'object') {
    throw new SimConfigError('config', 'Config must be an object');
  }
  if (!config.id || config.id.trim().length === 0) {
    throw new SimConfigError('id', 'Config id must be non-empty');
  }
  normalizeSeed(config.seed);

  if (!Array.isArray(config.nodes) || config.nodes.length === 0) {
    throw new SimConfigError('nodes', 'Config must define at least one node');
  }

  const nodeIds = new Set<string>();
  for (let i = 0; i < config.nodes.length; i += 1) {
    const node = config.nodes[i]!;
    validateNodeConfig(node, `nodes[${i}]`);
    if (nodeIds.has(node.id)) {
      throw new SimConfigError('nodes', `Duplicate node id "${node.id}"`);
    }
    nodeIds.add(node.id);
  }

  if (config.mode === 'single-node') {
    const primary = config.primaryNodeId ?? config.nodes[0]!.id;
    if (!nodeIds.has(primary)) {
      throw new SimConfigError('primaryNodeId', `Unknown primary node "${primary}"`);
    }
  } else if (config.mode === 'pipeline') {
    if (!config.pipeline) {
      throw new SimConfigError('pipeline', 'Pipeline mode requires pipeline topology');
    }
    const p = config.pipeline;
    if (!Array.isArray(p.apiNodeIds) || p.apiNodeIds.length === 0) {
      throw new SimConfigError('pipeline.apiNodeIds', 'Pipeline requires at least one API node');
    }
    for (const id of p.apiNodeIds) {
      if (!nodeIds.has(id)) {
        throw new SimConfigError('pipeline.apiNodeIds', `Unknown API node "${id}"`);
      }
    }
    for (const [key, id] of [
      ['dnsId', p.dnsId],
      ['wafId', p.wafId],
      ['tlsId', p.tlsId],
      ['lbId', p.lbId],
      ['cacheId', p.cacheId],
      ['dbId', p.dbId],
      ['serverId', p.serverId],
      ['externalId', p.externalId],
    ] as const) {
      if (id !== undefined && !nodeIds.has(id)) {
        throw new SimConfigError(`pipeline.${key}`, `Unknown node "${id}"`);
      }
    }
    if (p.serverCallProb !== undefined) {
      assertProbability('pipeline.serverCallProb', p.serverCallProb);
    }
    if (p.externalCallProb !== undefined) {
      assertProbability('pipeline.externalCallProb', p.externalCallProb);
    }
    if (p.cacheCallProb !== undefined) {
      assertProbability('pipeline.cacheCallProb', p.cacheCallProb);
    }
    if (p.cache) {
      assertPositive('pipeline.cache.ttlS', p.cache.ttlS);
      assertProbability('pipeline.cache.hotKeyHitRate', p.cache.hotKeyHitRate);
    }
  } else {
    throw new SimConfigError('mode', `Unknown mode "${String(config.mode)}"`);
  }

  if (!Array.isArray(config.arrivals) || config.arrivals.length === 0) {
    throw new SimConfigError('arrivals', 'At least one arrival segment is required');
  }
  for (let i = 0; i < config.arrivals.length; i += 1) {
    const seg = config.arrivals[i]!;
    assertNonNegative(`arrivals[${i}].startS`, seg.startS);
    assertNonNegative(`arrivals[${i}].ratePerS`, seg.ratePerS);
    if (seg.maliciousRatePerS !== undefined) {
      assertNonNegative(`arrivals[${i}].maliciousRatePerS`, seg.maliciousRatePerS);
    }
  }

  validateDefences(config.defences, nodeIds);

  if (config.sampleIntervalS !== undefined) {
    assertPositive('sampleIntervalS', config.sampleIntervalS);
  }
  if (config.latencyWindowS !== undefined) {
    assertPositive('latencyWindowS', config.latencyWindowS);
  }
  if (config.maxHistorySamples !== undefined) {
    assertIntRange('maxHistorySamples', config.maxHistorySamples, 1, 100_000);
  }
  if (config.revenuePerRequest !== undefined) {
    assertNonNegative('revenuePerRequest', config.revenuePerRequest);
  }
  if (config.baselineP95Ms !== undefined) {
    assertPositive('baselineP95Ms', config.baselineP95Ms);
  }
  if (config.analyticalWarmupS !== undefined) {
    assertNonNegative('analyticalWarmupS', config.analyticalWarmupS);
  }
}

export function assertPositiveArg(field: string, value: number): void {
  assertPositive(field, value);
}
