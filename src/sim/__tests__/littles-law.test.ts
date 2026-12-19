import { describe, expect, it } from 'vitest';
import {
  createEcommerceCheckoutPreset,
  createSingleNodePreset,
  SimulationEngine,
} from '../index';

describe("Little's Law (L = lambda * W)", () => {
  it('holds for single-node M/M/1 steady state', () => {
    const engine = new SimulationEngine(
      createSingleNodePreset({
        seed: 101,
        arrivalRate: 60,
        serviceRate: 100,
        workers: 1,
        warmupS: 20,
      }),
    );
    engine.runUntil(220);
    const stats = engine.getAnalyticalStats();
    expect(stats.completedCount).toBeGreaterThan(10_000);
    expect(stats.littlesLawRelError).toBeLessThan(0.02);
  });

  it('holds for multi-worker M/M/4 steady state', () => {
    const engine = new SimulationEngine(
      createSingleNodePreset({
        seed: 202,
        arrivalRate: 140,
        serviceRate: 50,
        workers: 4,
        warmupS: 20,
      }),
    );
    engine.runUntil(220);
    const stats = engine.getAnalyticalStats();
    expect(stats.completedCount).toBeGreaterThan(20_000);
    expect(stats.littlesLawRelError).toBeLessThan(0.02);
  });

  it('holds for full multi-hop ecommerce pipeline under steady load', () => {
    const preset = createEcommerceCheckoutPreset(303);
    preset.analyticalWarmupS = 10;
    const engine = new SimulationEngine(preset);
    engine.runUntil(120);
    const stats = engine.getAnalyticalStats();
    expect(stats.completedCount).toBeGreaterThan(3_000);
    expect(stats.littlesLawRelError).toBeLessThan(0.03);
  });
});
