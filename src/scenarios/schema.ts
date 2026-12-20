import type {
  ArrivalSegment,
  AutoScalerConfig,
  CircuitBreakerConfig,
  DefencesPatch,
  RateLimiterConfig,
  RetryConfig,
  WafConfig,
} from '../sim';

export type ScenarioPresetId =
  | 'ecommerce-checkout'
  | 'payment-gateway'
  | 'read-heavy-catalog'
  | 'messaging-app'
  | 'university-portal';

export interface ScenarioTimedEvent {
  timeS: number;
  kind: 'ddos' | 'cacheExpire' | 'latencySpike' | 'nodeCrash' | 'retryStorm' | 'credStuffing';
  ratePerS?: number;
  durationS?: number;
  nodeId?: string;
  factor?: number;
  description: string;
}

export interface ScenarioTrigger {
  kind: 'time' | 'errorRate' | 'p95Ms';
  value: number;
  minTimeS: number;
}

export interface ScenarioChoiceEffects {
  rateLimiter?: RateLimiterConfig;
  waf?: WafConfig;
  circuitBreaker?: CircuitBreakerConfig;
  autoScaler?: AutoScalerConfig;
  retry?: Partial<RetryConfig>;
  cacheCoalescing?: boolean;
  scaleApiTo?: number;
  nodeTimeouts?: Array<{ nodeId: string; timeoutS: number }>;
  dropAllTraffic?: boolean;
}

export interface ScenarioChoice {
  id: string;
  label: string;
  summary: string;
  effects: ScenarioChoiceEffects;
}

export interface ScenarioNodeOverride {
  nodeId: string;
  workers?: number;
  serviceRate?: number;
  queueCap?: number;
  timeoutS?: number;
}

export interface ScenarioDefinition {
  id: string;
  title: string;
  subtitle: string;
  briefing: string;
  preset: ScenarioPresetId;
  durationS: number;
  baselineP95Ms: number;
  revenuePerRequest: number;
  arrivals: ArrivalSegment[];
  initialDefences?: DefencesPatch;
  initialNodeTimeouts?: Array<{ nodeId: string; timeoutS: number }>;
  nodeOverrides?: ScenarioNodeOverride[];
  cacheHotKeyHitRate?: number;
  timedEvents: ScenarioTimedEvent[];
  trigger: ScenarioTrigger;
  immediateChoices: ScenarioChoice[];
  permanentChoices: ScenarioChoice[];
}

export class ScenarioValidationError extends Error {
  public readonly field: string;

  constructor(field: string, message: string) {
    super(`Invalid scenario [${field}]: ${message}`);
    this.name = 'ScenarioValidationError';
    this.field = field;
  }
}

const VALID_PRESETS = new Set<string>([
  'ecommerce-checkout',
  'payment-gateway',
  'read-heavy-catalog',
  'messaging-app',
  'university-portal',
]);
const VALID_EVENTS = new Set<string>([
  'ddos',
  'cacheExpire',
  'latencySpike',
  'nodeCrash',
  'retryStorm',
  'credStuffing',
]);
const VALID_TRIGGERS = new Set<string>(['time', 'errorRate', 'p95Ms']);
const VALID_RETRIES = new Set<string>(['none', 'blind', 'backoff']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNonEmptyString(field: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ScenarioValidationError(field, 'Expected non-empty string');
  }
  return value;
}

function assertFiniteNumber(field: string, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ScenarioValidationError(field, `Expected finite number, got ${String(value)}`);
  }
  return value;
}

function assertPositive(field: string, value: unknown): number {
  const n = assertFiniteNumber(field, value);
  if (n <= 0) {
    throw new ScenarioValidationError(field, `Expected > 0, got ${n}`);
  }
  return n;
}

function assertNonNegative(field: string, value: unknown): number {
  const n = assertFiniteNumber(field, value);
  if (n < 0) {
    throw new ScenarioValidationError(field, `Expected >= 0, got ${n}`);
  }
  return n;
}

function assertProb(field: string, value: unknown): number {
  const n = assertFiniteNumber(field, value);
  if (n < 0 || n > 1) {
    throw new ScenarioValidationError(field, `Expected probability in [0, 1], got ${n}`);
  }
  return n;
}

function validateEffects(field: string, raw: unknown): void {
  if (!isRecord(raw)) {
    throw new ScenarioValidationError(field, 'Expected object');
  }
  if (raw.rateLimiter !== undefined) {
    if (!isRecord(raw.rateLimiter) || typeof raw.rateLimiter.enabled !== 'boolean') {
      throw new ScenarioValidationError(`${field}.rateLimiter`, 'Invalid rateLimiter object');
    }
    assertPositive(`${field}.rateLimiter.ratePerS`, raw.rateLimiter.ratePerS);
    assertPositive(`${field}.rateLimiter.burst`, raw.rateLimiter.burst);
  }
  if (raw.waf !== undefined) {
    if (!isRecord(raw.waf) || typeof raw.waf.enabled !== 'boolean') {
      throw new ScenarioValidationError(`${field}.waf`, 'Invalid waf object');
    }
    assertProb(`${field}.waf.detectRate`, raw.waf.detectRate);
  }
  if (raw.circuitBreaker !== undefined) {
    if (!isRecord(raw.circuitBreaker) || typeof raw.circuitBreaker.enabled !== 'boolean') {
      throw new ScenarioValidationError(`${field}.circuitBreaker`, 'Invalid circuitBreaker');
    }
    assertNonEmptyString(`${field}.circuitBreaker.targetNodeId`, raw.circuitBreaker.targetNodeId);
    assertPositive(`${field}.circuitBreaker.windowS`, raw.circuitBreaker.windowS);
    assertProb(`${field}.circuitBreaker.errorRate`, raw.circuitBreaker.errorRate);
    assertPositive(`${field}.circuitBreaker.minRequests`, raw.circuitBreaker.minRequests);
    assertPositive(`${field}.circuitBreaker.openS`, raw.circuitBreaker.openS);
    assertPositive(`${field}.circuitBreaker.probes`, raw.circuitBreaker.probes);
  }
  if (raw.autoScaler !== undefined) {
    if (!isRecord(raw.autoScaler) || typeof raw.autoScaler.enabled !== 'boolean') {
      throw new ScenarioValidationError(`${field}.autoScaler`, 'Invalid autoScaler');
    }
    const minN = assertPositive(`${field}.autoScaler.minNodes`, raw.autoScaler.minNodes);
    const maxN = assertPositive(`${field}.autoScaler.maxNodes`, raw.autoScaler.maxNodes);
    if (maxN < minN) {
      throw new ScenarioValidationError(`${field}.autoScaler.maxNodes`, 'maxNodes < minNodes');
    }
    const downB = assertProb(`${field}.autoScaler.downBelow`, raw.autoScaler.downBelow);
    const upA = assertProb(`${field}.autoScaler.upAbove`, raw.autoScaler.upAbove);
    if (downB >= upA) {
      throw new ScenarioValidationError(`${field}.autoScaler`, 'downBelow must be < upAbove');
    }
    assertNonNegative(`${field}.autoScaler.upHoldS`, raw.autoScaler.upHoldS);
    assertNonNegative(`${field}.autoScaler.downHoldS`, raw.autoScaler.downHoldS);
    assertNonNegative(`${field}.autoScaler.spinUpS`, raw.autoScaler.spinUpS);
    assertNonNegative(`${field}.autoScaler.cooldownS`, raw.autoScaler.cooldownS);
  }
  if (raw.retry !== undefined) {
    if (!isRecord(raw.retry)) {
      throw new ScenarioValidationError(`${field}.retry`, 'Expected object');
    }
    if (raw.retry.policy !== undefined) {
      if (typeof raw.retry.policy !== 'string' || !VALID_RETRIES.has(raw.retry.policy)) {
        throw new ScenarioValidationError(`${field}.retry.policy`, 'Invalid retry policy');
      }
    }
    if (raw.retry.maxRetries !== undefined) {
      const r = assertNonNegative(`${field}.retry.maxRetries`, raw.retry.maxRetries);
      if (!Number.isInteger(r) || r > 20) {
        throw new ScenarioValidationError(`${field}.retry.maxRetries`, 'Must be integer in [0, 20]');
      }
    }
    if (raw.retry.baseS !== undefined) {
      assertNonNegative(`${field}.retry.baseS`, raw.retry.baseS);
    }
  }
  if (raw.cacheCoalescing !== undefined && typeof raw.cacheCoalescing !== 'boolean') {
    throw new ScenarioValidationError(`${field}.cacheCoalescing`, 'Expected boolean');
  }
  if (raw.dropAllTraffic !== undefined && typeof raw.dropAllTraffic !== 'boolean') {
    throw new ScenarioValidationError(`${field}.dropAllTraffic`, 'Expected boolean');
  }
  if (raw.scaleApiTo !== undefined) {
    const n = assertPositive(`${field}.scaleApiTo`, raw.scaleApiTo);
    if (!Number.isInteger(n) || n > 12) {
      throw new ScenarioValidationError(`${field}.scaleApiTo`, 'Must be integer in [1, 12]');
    }
  }
  if (raw.nodeTimeouts !== undefined) {
    if (!Array.isArray(raw.nodeTimeouts)) {
      throw new ScenarioValidationError(`${field}.nodeTimeouts`, 'Expected array');
    }
    for (let i = 0; i < raw.nodeTimeouts.length; i += 1) {
      const nt = raw.nodeTimeouts[i];
      if (!isRecord(nt)) {
        throw new ScenarioValidationError(`${field}.nodeTimeouts[${i}]`, 'Expected object');
      }
      assertNonEmptyString(`${field}.nodeTimeouts[${i}].nodeId`, nt.nodeId);
      assertPositive(`${field}.nodeTimeouts[${i}].timeoutS`, nt.timeoutS);
    }
  }
}

function validateChoices(field: string, raw: unknown): void {
  if (!Array.isArray(raw) || raw.length < 2) {
    throw new ScenarioValidationError(field, 'Must provide at least 2 choices');
  }
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (!isRecord(c)) {
      throw new ScenarioValidationError(`${field}[${i}]`, 'Expected object');
    }
    const id = assertNonEmptyString(`${field}[${i}].id`, c.id);
    if (seen.has(id)) {
      throw new ScenarioValidationError(`${field}[${i}].id`, `Duplicate choice id "${id}"`);
    }
    seen.add(id);
    assertNonEmptyString(`${field}[${i}].label`, c.label);
    assertNonEmptyString(`${field}[${i}].summary`, c.summary);
    validateEffects(`${field}[${i}].effects`, c.effects);
  }
}

export function validateScenario(raw: unknown): ScenarioDefinition {
  if (!isRecord(raw)) {
    throw new ScenarioValidationError('root', 'Scenario must be a JSON object');
  }

  assertNonEmptyString('id', raw.id);
  assertNonEmptyString('title', raw.title);
  assertNonEmptyString('subtitle', raw.subtitle);
  assertNonEmptyString('briefing', raw.briefing);

  if (typeof raw.preset !== 'string' || !VALID_PRESETS.has(raw.preset)) {
    throw new ScenarioValidationError('preset', `Unknown preset "${String(raw.preset)}"`);
  }

  assertPositive('durationS', raw.durationS);
  assertPositive('baselineP95Ms', raw.baselineP95Ms);
  assertNonNegative('revenuePerRequest', raw.revenuePerRequest);

  if (raw.cacheHotKeyHitRate !== undefined) {
    assertProb('cacheHotKeyHitRate', raw.cacheHotKeyHitRate);
  }
  if (raw.nodeOverrides !== undefined) {
    if (!Array.isArray(raw.nodeOverrides)) {
      throw new ScenarioValidationError('nodeOverrides', 'Expected array');
    }
    for (let i = 0; i < raw.nodeOverrides.length; i += 1) {
      const ov = raw.nodeOverrides[i];
      if (!isRecord(ov)) {
        throw new ScenarioValidationError(`nodeOverrides[${i}]`, 'Expected object');
      }
      assertNonEmptyString(`nodeOverrides[${i}].nodeId`, ov.nodeId);
      if (ov.workers !== undefined) assertPositive(`nodeOverrides[${i}].workers`, ov.workers);
      if (ov.serviceRate !== undefined) assertPositive(`nodeOverrides[${i}].serviceRate`, ov.serviceRate);
      if (ov.queueCap !== undefined) assertNonNegative(`nodeOverrides[${i}].queueCap`, ov.queueCap);
      if (ov.timeoutS !== undefined) assertPositive(`nodeOverrides[${i}].timeoutS`, ov.timeoutS);
    }
  }

  if (!Array.isArray(raw.arrivals) || raw.arrivals.length === 0) {
    throw new ScenarioValidationError('arrivals', 'Expected non-empty arrival schedule');
  }
  for (let i = 0; i < raw.arrivals.length; i += 1) {
    const seg = raw.arrivals[i];
    if (!isRecord(seg)) {
      throw new ScenarioValidationError(`arrivals[${i}]`, 'Expected object');
    }
    assertNonNegative(`arrivals[${i}].startS`, seg.startS);
    assertNonNegative(`arrivals[${i}].ratePerS`, seg.ratePerS);
    if (seg.maliciousRatePerS !== undefined) {
      assertNonNegative(`arrivals[${i}].maliciousRatePerS`, seg.maliciousRatePerS);
    }
  }

  if (!Array.isArray(raw.timedEvents)) {
    throw new ScenarioValidationError('timedEvents', 'Expected array');
  }
  for (let i = 0; i < raw.timedEvents.length; i += 1) {
    const ev = raw.timedEvents[i];
    if (!isRecord(ev)) {
      throw new ScenarioValidationError(`timedEvents[${i}]`, 'Expected object');
    }
    assertNonNegative(`timedEvents[${i}].timeS`, ev.timeS);
    if (typeof ev.kind !== 'string' || !VALID_EVENTS.has(ev.kind)) {
      throw new ScenarioValidationError(`timedEvents[${i}].kind`, `Unknown event kind "${String(ev.kind)}"`);
    }
    assertNonEmptyString(`timedEvents[${i}].description`, ev.description);
    if (ev.kind === 'ddos' || ev.kind === 'credStuffing') {
      assertPositive(`timedEvents[${i}].ratePerS`, ev.ratePerS);
      assertPositive(`timedEvents[${i}].durationS`, ev.durationS);
    } else if (ev.kind === 'latencySpike') {
      assertNonEmptyString(`timedEvents[${i}].nodeId`, ev.nodeId);
      assertPositive(`timedEvents[${i}].factor`, ev.factor);
      assertPositive(`timedEvents[${i}].durationS`, ev.durationS);
    } else if (ev.kind === 'nodeCrash') {
      assertNonEmptyString(`timedEvents[${i}].nodeId`, ev.nodeId);
      assertPositive(`timedEvents[${i}].durationS`, ev.durationS);
    } else if (ev.kind === 'retryStorm') {
      assertPositive(`timedEvents[${i}].durationS`, ev.durationS);
      if (ev.factor !== undefined) {
        assertPositive(`timedEvents[${i}].factor`, ev.factor);
      }
    }
  }

  if (!isRecord(raw.trigger)) {
    throw new ScenarioValidationError('trigger', 'Expected object');
  }
  if (typeof raw.trigger.kind !== 'string' || !VALID_TRIGGERS.has(raw.trigger.kind)) {
    throw new ScenarioValidationError('trigger.kind', `Unknown trigger "${String(raw.trigger.kind)}"`);
  }
  assertNonNegative('trigger.value', raw.trigger.value);
  assertNonNegative('trigger.minTimeS', raw.trigger.minTimeS);

  validateChoices('immediateChoices', raw.immediateChoices);
  validateChoices('permanentChoices', raw.permanentChoices);

  return raw as unknown as ScenarioDefinition;
}
