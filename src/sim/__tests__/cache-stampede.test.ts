import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../index';
import type { SimConfig } from '../types';

function makeStampedeConfig(coalescing: boolean, dbFailRate = 0): SimConfig {
  return {
    id: 'stampede-test',
    mode: 'pipeline',
    seed: 77,
    nodes: [
      { id: 'api-1', kind: 'api', label: 'API', workers: 30, serviceRate: 500, queueCap: 100, timeoutS: 2 },
      { id: 'cache', kind: 'cache', label: 'Cache', workers: 30, serviceRate: 2000, queueCap: 100, timeoutS: 1 },
      { id: 'db', kind: 'db', label: 'DB', workers: 20, serviceRate: 5, queueCap: 100, timeoutS: 2, failRate: dbFailRate },
    ],
    pipeline: {
      apiNodeIds: ['api-1'],
      cacheId: 'cache',
      dbId: 'db',
      cacheCallProb: 1,
      externalCallProb: 0,
      cache: { ttlS: 10, hotKeyHitRate: 1.0 },
    },
    arrivals: [{ startS: 0, ratePerS: 120 }],
    defences: {
      retry: { policy: 'none', maxRetries: 0, baseS: 0 },
      cacheCoalescing: coalescing,
    },
    sampleIntervalS: 0.25,
  };
}

describe('Cache Stampede & Singleflight Coalescing', () => {
  it('hits DB with a burst without coalescing and with exactly 1 query with coalescing', () => {
    const uncoalesced = new SimulationEngine(makeStampedeConfig(false));
    uncoalesced.runUntil(1);
    const beforeBurstU = uncoalesced.getLatestSample().dbQueriesTotal;
    uncoalesced.injectCacheExpire();
    uncoalesced.runUntil(1.25);
    const burstQueries = uncoalesced.getLatestSample().dbQueriesTotal - beforeBurstU;

    const coalesced = new SimulationEngine(makeStampedeConfig(true));
    coalesced.runUntil(1);
    const beforeBurstC = coalesced.getLatestSample().dbQueriesTotal;
    coalesced.injectCacheExpire();
    coalesced.runUntil(1.25);
    const singleflightQueries = coalesced.getLatestSample().dbQueriesTotal - beforeBurstC;

    expect(burstQueries).toBeGreaterThan(5);
    expect(singleflightQueries).toBe(1);
  });

  it('never deadlocks or drifts conservation when the coalesced leader fails at DB', () => {
    const engine = new SimulationEngine(makeStampedeConfig(true, 1.0));
    engine.runUntil(0.5);
    engine.injectCacheExpire();
    engine.runUntil(1.5);
    // Stop arrivals so we can assert every coalesced waiter drains cleanly after leader failure.
    engine.setBaseArrivalRate(0);
    engine.runUntil(5.0);
    const latest = engine.getLatestSample();
    expect(latest.conservationDelta).toBe(0);
    expect(latest.inFlight).toBe(0);
    expect(latest.failedTotal).toBeGreaterThan(0);
    expect(latest.cacheCoalescedTotal).toBeGreaterThan(0);
    const cacheSnap = latest.nodes.find((n) => n.id === 'cache');
    expect(cacheSnap?.cacheCoalescedWaiters).toBe(0);
  });
});
