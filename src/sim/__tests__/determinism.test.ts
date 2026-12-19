import { describe, expect, it } from 'vitest';
import { createEcommerceCheckoutPreset, SimulationEngine } from '../index';

function runScenario(seed: string | number) {
  const preset = createEcommerceCheckoutPreset(seed);
  preset.defences.waf = { enabled: true, detectRate: 0.9 };
  preset.defences.cacheCoalescing = true;
  preset.defences.retry = { policy: 'backoff', maxRetries: 2, baseS: 0.08 };
  const engine = new SimulationEngine(preset);
  engine.runUntil(5);
  engine.injectDdos(180, 8);
  engine.injectCacheExpire();
  engine.runUntil(15);
  engine.injectLatencySpike('db', 4, 6);
  engine.runUntil(30);
  return {
    history: engine.getHistory(),
    events: engine.getEventLog(),
  };
}

describe('Determinism', () => {
  it('produces identical metrics and event logs for the same seed', () => {
    const a = runScenario('winter-2026');
    const b = runScenario('winter-2026');
    expect(a.history).toEqual(b.history);
    expect(a.events).toEqual(b.events);
  });

  it('produces different trajectories for different seeds', () => {
    const a = runScenario(111);
    const b = runScenario(222);
    expect(a.history).not.toEqual(b.history);
  });
});
