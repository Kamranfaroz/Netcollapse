import { describe, expect, it } from 'vitest';
import { AutoScaler, createEcommerceCheckoutPreset, SimulationEngine } from '../index';

describe('Auto-Scaler Hysteresis & Graceful Draining', () => {
  it('enforces upHoldS, cooldownS, and downHoldS without flapping', () => {
    const scaler = new AutoScaler({
      enabled: true,
      minNodes: 1,
      maxNodes: 4,
      upAbove: 0.7,
      downBelow: 0.2,
      upHoldS: 5,
      downHoldS: 20,
      spinUpS: 3,
      cooldownS: 8,
    });

    // Not sustained long enough
    expect(scaler.evaluate(0, 0.85, 1, 0)).toBe('none');
    expect(scaler.evaluate(4.9, 0.85, 1, 0)).toBe('none');
    // Sustained 5s -> scale up
    expect(scaler.evaluate(5.0, 0.85, 1, 0)).toBe('scale-up');
    // Cooldown prevents flapping even under continued pressure
    expect(scaler.evaluate(10.0, 0.95, 2, 0)).toBe('none');
    expect(scaler.evaluate(12.9, 0.95, 2, 0)).toBe('none');
    // Down hysteresis requires 20s below threshold
    expect(scaler.evaluate(20.0, 0.05, 2, 0)).toBe('none');
    expect(scaler.evaluate(39.9, 0.05, 2, 0)).toBe('none');
    expect(scaler.evaluate(40.0, 0.05, 2, 0)).toBe('scale-down');
  });

  it('scales API pool up and back down with zero conservation drift', () => {
    const preset = createEcommerceCheckoutPreset('autoscaler-test');
    preset.nodes = preset.nodes.map((n) =>
      n.id === 'db' ? { ...n, workers: 16, serviceRate: 200 } : n,
    );
    preset.defences.autoScaler = {
      enabled: true,
      minNodes: 1,
      maxNodes: 4,
      upAbove: 0.2,
      downBelow: 0.05,
      upHoldS: 2,
      downHoldS: 6,
      spinUpS: 2,
      cooldownS: 3,
    };
    const engine = new SimulationEngine(preset);
    engine.setBaseArrivalRate(120);
    engine.injectLatencySpike('api-1', 6, 12);
    engine.injectLatencySpike('api-2', 6, 12);
    engine.runUntil(12);
    const peaked = Math.max(...engine.getHistory().map((s) => s.activeApiNodes + s.bootingApiNodes));
    expect(peaked).toBeGreaterThanOrEqual(3);

    engine.setBaseArrivalRate(10);
    engine.runUntil(40);
    for (const s of engine.getHistory()) {
      expect(s.conservationDelta).toBe(0);
    }
  });
});
