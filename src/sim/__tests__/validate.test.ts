import { describe, expect, it } from 'vitest';
import {
  createEcommerceCheckoutPreset,
  normalizeSeed,
  SimConfigError,
  SimulationEngine,
  validateSimConfig,
} from '../index';

describe('Config Validation & Hostile Inputs', () => {
  it('normalizes weird string and numeric seeds deterministically', () => {
    expect(normalizeSeed('')).toBeGreaterThan(0);
    expect(normalizeSeed(0)).toBeGreaterThan(0);
    expect(normalizeSeed(-42)).toBeGreaterThan(0);
    expect(normalizeSeed(3.99)).toBe(normalizeSeed(3));
    expect(normalizeSeed('winter-2026')).toBe(normalizeSeed('winter-2026'));
    expect(() => normalizeSeed(Number.NaN)).toThrow(SimConfigError);
    expect(() => normalizeSeed(Number.POSITIVE_INFINITY)).toThrow(SimConfigError);
  });

  it('rejects invalid node configs, unknown references, and NaN parameters', () => {
    const base = () => createEcommerceCheckoutPreset(1);

    const zeroWorkers = base();
    zeroWorkers.nodes[0]!.workers = 0;
    expect(() => validateSimConfig(zeroWorkers)).toThrow(SimConfigError);

    const negRate = base();
    negRate.nodes[0]!.serviceRate = -5;
    expect(() => validateSimConfig(negRate)).toThrow(SimConfigError);

    const badQueue = base();
    badQueue.nodes[0]!.queueCap = 1.5;
    expect(() => validateSimConfig(badQueue)).toThrow(SimConfigError);

    const dupNodes = base();
    dupNodes.nodes.push({ ...dupNodes.nodes[0]! });
    expect(() => validateSimConfig(dupNodes)).toThrow(SimConfigError);

    const badBreaker = base();
    badBreaker.defences.circuitBreakers = [
      {
        enabled: true,
        targetNodeId: 'does-not-exist',
        windowS: 5,
        errorRate: 0.5,
        minRequests: 5,
        openS: 5,
        probes: 2,
      },
    ];
    expect(() => validateSimConfig(badBreaker)).toThrow(SimConfigError);

    const badScaler = base();
    badScaler.defences.autoScaler = {
      enabled: true,
      minNodes: 2,
      maxNodes: 4,
      upAbove: 0.4,
      downBelow: 0.6,
      upHoldS: 5,
      downHoldS: 10,
      spinUpS: 2,
      cooldownS: 5,
    };
    expect(() => validateSimConfig(badScaler)).toThrow(SimConfigError);

    const badWaf = base();
    badWaf.defences.waf = { enabled: true, detectRate: 1.5 };
    expect(() => validateSimConfig(badWaf)).toThrow(SimConfigError);

    const nanArrival = base();
    nanArrival.arrivals = [{ startS: 0, ratePerS: Number.NaN }];
    expect(() => new SimulationEngine(nanArrival)).toThrow(SimConfigError);
  });

  it('rejects hostile runtime chaos injector calls cleanly', () => {
    const engine = new SimulationEngine(createEcommerceCheckoutPreset(42));
    expect(() => engine.injectDdos(-10, 5)).toThrow(SimConfigError);
    expect(() => engine.injectLatencySpike('missing', 5, 5)).toThrow(SimConfigError);
    expect(() => engine.injectNodeCrash('db', 0)).toThrow(SimConfigError);
    expect(() => engine.advance(-1)).toThrow(SimConfigError);
    expect(() => engine.advance(Number.NaN)).toThrow(SimConfigError);
    expect(() => engine.runUntil(-5)).toThrow(SimConfigError);
    expect(() => engine.fixNode('missing')).toThrow(SimConfigError);
    expect(() => engine.boostNode('missing', 2, 10)).toThrow(SimConfigError);
    expect(() => engine.boostNode('db', 0, 10)).toThrow(SimConfigError);
  });

  it('fixes crashed/slowed nodes immediately and applies reversible speed boosts', () => {
    const engine = new SimulationEngine(createEcommerceCheckoutPreset(42));
    engine.runUntil(1);
    engine.injectNodeCrash('api-1', 15);
    engine.injectLatencySpike('api-1', 6, 15);
    engine.runUntil(1.5);
    expect(engine.getLatestSample().nodes.find((n) => n.id === 'api-1')?.status).toBe('crashed');

    engine.fixNode('api-1');
    engine.runUntil(2);
    const fixed = engine.getLatestSample().nodes.find((n) => n.id === 'api-1');
    expect(fixed?.status).toBe('ok');
    expect(fixed?.latencyFactor).toBe(1);
    expect(engine.getActiveFaults().filter((f) => f.nodeId === 'api-1').length).toBe(0);

    engine.boostNode('api-1', 2, 4);
    engine.runUntil(2.5);
    expect(engine.getLatestSample().nodes.find((n) => n.id === 'api-1')?.latencyFactor).toBeCloseTo(0.5, 5);
    engine.runUntil(7);
    expect(engine.getLatestSample().nodes.find((n) => n.id === 'api-1')?.latencyFactor).toBe(1);
    expect(engine.getLatestSample().conservationDelta).toBe(0);
  });

  it('clears all active faults (DDoS, crash, latency, retry storm) cleanly with zero conservation drift', () => {
    const engine = new SimulationEngine(createEcommerceCheckoutPreset(99));
    engine.runUntil(1);
    engine.injectDdos(250, 20);
    engine.injectNodeCrash('api-1', 20);
    engine.injectLatencySpike('db', 15, 20);
    engine.injectRetryStorm(20, 'db', 10);
    expect(engine.getActiveFaults().length).toBeGreaterThanOrEqual(4);
    expect(engine.getDefences().retry.policy).toBe('blind');

    engine.clearAllFaults();
    expect(engine.getActiveFaults().length).toBe(0);
    expect(engine.getDefences().retry.policy).toBe('none');

    engine.runUntil(12);
    const s = engine.getLatestSample();
    expect(s.conservationDelta).toBe(0);
    expect(s.nodes.find((n) => n.id === 'api-1')?.status).toBe('ok');
    expect(s.nodes.find((n) => n.id === 'db')?.latencyFactor).toBe(1);
  });
});
