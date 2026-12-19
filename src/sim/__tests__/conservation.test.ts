import { describe, expect, it } from 'vitest';
import { createEcommerceCheckoutPreset, SimulationEngine } from '../index';

describe('Request Conservation Law', () => {
  it('maintains arrivals = succeeded + failed + dropped + inFlight at every sample under compound chaos', () => {
    const preset = createEcommerceCheckoutPreset('chaos-conservation-1');
    preset.defences.waf = { enabled: true, detectRate: 0.85 };
    preset.defences.rateLimiter = { enabled: true, ratePerS: 90, burst: 20 };
    preset.defences.autoScaler = {
      enabled: true,
      minNodes: 1,
      maxNodes: 5,
      upAbove: 0.3,
      downBelow: 0.1,
      upHoldS: 2,
      downHoldS: 4,
      spinUpS: 2,
      cooldownS: 3,
    };
    preset.defences.cacheCoalescing = true;
    preset.defences.retry = { policy: 'backoff', maxRetries: 2, baseS: 0.05 };
    if (preset.defences.circuitBreakers) {
      for (const cb of preset.defences.circuitBreakers) {
        cb.enabled = true;
      }
    }

    const engine = new SimulationEngine(preset);

    // Step through compound faults: DDoS, latency spike, cache expiry, node crash, retry storm.
    engine.runUntil(5);
    engine.injectDdos(250, 12);
    engine.runUntil(8);
    engine.injectCacheExpire();
    engine.injectLatencySpike('external', 8, 10);
    engine.runUntil(12);
    engine.injectNodeCrash('api-2', 6);
    engine.runUntil(15);
    engine.injectRetryStorm(8, 'db', 5);
    engine.runUntil(35);
    engine.injectCacheExpire();
    engine.runUntil(55);

    const history = engine.getHistory();
    expect(history.length).toBeGreaterThanOrEqual(100);
    for (const s of history) {
      expect(s.conservationDelta, `t=${s.timeS}s`).toBe(0);
      expect(s.arrivalsTotal).toBe(
        s.succeededTotal + s.failedTotal + s.droppedTotal + s.inFlight,
      );
    }

    const final = engine.getLatestSample();
    expect(final.arrivalsTotal).toBeGreaterThan(2000);
    expect(final.blockedTotal).toBeGreaterThan(0);
    expect(final.rateLimitedTotal).toBeGreaterThan(0);
    expect(final.inFlight).toBeGreaterThanOrEqual(0);
  });

  it('maintains conservation across uncoalesced stampede and immediate API scaling', () => {
    const preset = createEcommerceCheckoutPreset('chaos-conservation-2');
    preset.defences.cacheCoalescing = false;
    preset.defences.retry = { policy: 'blind', maxRetries: 2, baseS: 0.05 };
    const engine = new SimulationEngine(preset);

    engine.setBaseArrivalRate(140);
    engine.runUntil(4);
    engine.injectCacheExpire();
    engine.scaleApiNodesImmediate(4);
    engine.runUntil(12);
    engine.scaleApiNodesImmediate(1);
    engine.runUntil(25);

    for (const s of engine.getHistory()) {
      expect(s.conservationDelta, `t=${s.timeS}s`).toBe(0);
    }
  });
});
