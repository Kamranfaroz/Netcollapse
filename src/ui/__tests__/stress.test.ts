import { describe, expect, it } from 'vitest';
import {
  createEcommerceCheckoutPreset,
  createPaymentGatewayPreset,
  createReadHeavyCatalogPreset,
  SimulationEngine,
  type NodeMetricsSnapshot,
} from '../../sim';
import {
  computeNodeStress,
  computeNodeVisualState,
  computeSystemTier,
  isNodeUp,
  NODE_PALETTES,
} from '../stress';

function makeNode(overrides: Partial<NodeMetricsSnapshot> = {}): NodeMetricsSnapshot {
  return {
    id: 'api-1',
    kind: 'api',
    label: 'API-1',
    status: 'ok',
    workers: 4,
    busy: 1,
    busyFraction: 0.25,
    queueLength: 0,
    queueCap: 40,
    queueFill: 0,
    dropped503: 0,
    completed: 100,
    p95Ms: 100,
    errorRate: 0,
    latencyFactor: 1,
    ...overrides,
  };
}

describe('UI Stress Mapping & Visual State', () => {
  it('computes stress using exact max(queueFill, (p95/base - 1)/4, errorRate/0.2) clamped to [0,1]', () => {
    expect(computeNodeStress(makeNode({ queueFill: 0.25 }), 100)).toBeCloseTo(0.25, 5);
    expect(computeNodeStress(makeNode({ p95Ms: 300 }), 100)).toBeCloseTo(0.5, 5);
    expect(computeNodeStress(makeNode({ errorRate: 0.14 }), 100)).toBeCloseTo(0.7, 5);
    expect(computeNodeStress(makeNode({ errorRate: 0.9, p95Ms: 9999 }), 100)).toBe(1);
    expect(computeNodeStress(makeNode({ p95Ms: 0, queueFill: 0, errorRate: 0 }), 100)).toBe(0);
  });

  it('maps nominal, warn, critical, and broken tiers with distinct palettes and honest shake/sweat', () => {
    const nominal = computeNodeVisualState(makeNode({ queueFill: 0.15 }), 100);
    expect(nominal.tier).toBe('nominal');
    expect(nominal.palette.b).toBe(NODE_PALETTES.api.b);
    expect(nominal.sweatCount).toBe(0);
    expect(nominal.shakePx).toBe(0);

    const warn = computeNodeVisualState(makeNode({ queueFill: 0.55 }), 100);
    expect(warn.tier).toBe('elevated');
    expect(warn.palette.b).toBe('#f59e0b');
    expect(warn.palette.a).toBe(NODE_PALETTES.api.b);
    expect(warn.sweatCount).toBe(2);
    expect(warn.shakePx).toBeCloseTo(0.55 * 0.55 * 3, 4);

    const crit = computeNodeVisualState(makeNode({ queueFill: 0.85 }), 100);
    expect(crit.tier).toBe('critical');
    expect(crit.palette.b).toBe('#ff2e4c');
    expect(crit.sweatCount).toBe(4);
    expect(crit.shakePx).toBeCloseTo(0.85 * 0.85 * 3, 4);

    const broken = computeNodeVisualState(makeNode({ status: 'crashed' }), 100);
    expect(broken.tier).toBe('broken');
    expect(broken.broken).toBe(true);
    expect(broken.sweatCount).toBe(0);
    expect(broken.shakePx).toBe(0);
    expect(broken.bubbleText).toBe('CRASH 503');
  });

  it('loads all three presets cleanly and computes system tiers without errors', () => {
    const presets = [
      createEcommerceCheckoutPreset('p1'),
      createPaymentGatewayPreset('p2'),
      createReadHeavyCatalogPreset('p3'),
    ];
    for (const cfg of presets) {
      const engine = new SimulationEngine(cfg);
      engine.runUntil(4);
      const sample = engine.getLatestSample();
      expect(sample.conservationDelta).toBe(0);
      const tier = computeSystemTier(sample.nodes, cfg.baselineP95Ms ?? 120);
      expect(['nominal', 'elevated', 'critical', 'broken']).toContain(tier);
      for (const n of sample.nodes) {
        const vis = computeNodeVisualState(n, cfg.baselineP95Ms ?? 120);
        expect(vis.stress).toBeGreaterThanOrEqual(0);
        expect(vis.stress).toBeLessThanOrEqual(1);
      }
    }
  });

  it('reports nodes as up only when not crashed, booting, draining, or missing', () => {
    expect(isNodeUp(undefined)).toBe(false);
    expect(isNodeUp(makeNode({ status: 'ok' }))).toBe(true);
    expect(isNodeUp(makeNode({ status: 'crashed' }))).toBe(false);
    expect(isNodeUp(makeNode({ status: 'booting' }))).toBe(false);
    expect(isNodeUp(makeNode({ status: 'draining' }))).toBe(false);
  });
});
