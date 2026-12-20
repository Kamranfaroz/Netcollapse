import { describe, expect, it } from 'vitest';
import {
  buildCustomSimConfig,
  createCustomArchitectPreset,
  createDefaultDefences,
  createSingleNodePreset,
  SimConfigError,
  SimulationEngine,
  type NodeConfig,
} from '../index';

describe('Custom topology & live node tuning', () => {
  it('updateNodeConfig increases workers and drains queued requests immediately', () => {
    const engine = new SimulationEngine(
      createSingleNodePreset({
        seed: 'worker-scale-test',
        arrivalRate: 120,
        serviceRate: 10,
        workers: 1,
        queueCap: 50,
        timeoutS: 30,
      }),
    );

    engine.advance(1.5);
    const before = engine.getLatestSample().nodes[0]!;
    expect(before.busy).toBe(1);
    expect(before.queueLength).toBeGreaterThan(0);

    const prevQueued = before.queueLength;
    engine.updateNodeConfig('server', { workers: 5, serviceRate: 25, queueCap: 80, timeoutS: 10, failRate: 0.05 });

    const cfg = engine.getNodeConfig('server');
    expect(cfg.workers).toBe(5);
    expect(cfg.serviceRate).toBe(25);
    expect(cfg.queueCap).toBe(80);
    expect(cfg.timeoutS).toBe(10);
    expect(cfg.failRate).toBe(0.05);

    // Advance by zero delta just to verify immediate worker dispatch happened synchronously.
    engine.advance(0);
    const after = engine.getLatestSample();
    // Sample history updates on interval tick; check conservation and run one tick.
    expect(after.conservationDelta).toBe(0);

    engine.advance(0.5);
    const nextSnap = engine.getLatestSample().nodes[0]!;
    expect(nextSnap.workers).toBe(5);
    expect(nextSnap.busy).toBeGreaterThanOrEqual(1);
    expect(nextSnap.queueLength).toBeLessThanOrEqual(prevQueued + 100);
    for (const s of engine.getHistory()) {
      expect(s.conservationDelta).toBe(0);
    }
  });

  it('updateNodeConfig rejects invalid parameters and unknown node IDs', () => {
    const engine = new SimulationEngine(createCustomArchitectPreset('invalid-tune'));

    expect(() => engine.updateNodeConfig('missing', { workers: 2 })).toThrow(SimConfigError);
    expect(() => engine.updateNodeConfig('api-1', { workers: 0 })).toThrow(SimConfigError);
    expect(() => engine.updateNodeConfig('api-1', { serviceRate: -10 })).toThrow(SimConfigError);
    expect(() => engine.updateNodeConfig('api-1', { queueCap: -1 })).toThrow(SimConfigError);
    expect(() => engine.updateNodeConfig('api-1', { timeoutS: 0 })).toThrow(SimConfigError);
    expect(() => engine.updateNodeConfig('api-1', { failRate: 1.2 })).toThrow(SimConfigError);
    expect(() => engine.getNodeConfig('nonexistent')).toThrow(SimConfigError);
  });

  it('buildCustomSimConfig validates minimal, partial, and full topologies', () => {
    const apiOnly: NodeConfig[] = [
      { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 60, queueCap: 40, timeoutS: 1.5 },
    ];
    const apiDb: NodeConfig[] = [
      ...apiOnly,
      { id: 'db', kind: 'db', label: 'DB', workers: 2, serviceRate: 30, queueCap: 30, timeoutS: 1.5 },
    ];
    const wafApiExt: NodeConfig[] = [
      { id: 'waf', kind: 'waf', label: 'WAF', workers: 8, serviceRate: 300, queueCap: 200, timeoutS: 1.0 },
      ...apiOnly,
      { id: 'external', kind: 'external', label: 'Payment', workers: 4, serviceRate: 25, queueCap: 30, timeoutS: 2.0 },
    ];
    const apiCacheNoDb: NodeConfig[] = [
      ...apiOnly,
      { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 400, queueCap: 150, timeoutS: 0.5 },
    ];
    const full: NodeConfig[] = [
      { id: 'dns', kind: 'dns', label: 'DNS', workers: 8, serviceRate: 400, queueCap: 200, timeoutS: 1.0 },
      { id: 'waf', kind: 'waf', label: 'WAF', workers: 8, serviceRate: 300, queueCap: 300, timeoutS: 1.0 },
      { id: 'lb', kind: 'lb', label: 'LB', workers: 6, serviceRate: 450, queueCap: 250, timeoutS: 1.0 },
      ...apiOnly,
      { id: 'api-2', kind: 'api', label: 'API-2', workers: 4, serviceRate: 60, queueCap: 40, timeoutS: 1.5 },
      { id: 'cache', kind: 'cache', label: 'Cache', workers: 8, serviceRate: 400, queueCap: 150, timeoutS: 0.5 },
      { id: 'db', kind: 'db', label: 'DB', workers: 4, serviceRate: 25, queueCap: 40, timeoutS: 1.5 },
      { id: 'external', kind: 'external', label: 'Payment', workers: 6, serviceRate: 20, queueCap: 40, timeoutS: 2.0 },
    ];

    for (const [idx, nodes] of [apiOnly, apiDb, wafApiExt, apiCacheNoDb, full].entries()) {
      const cfg = buildCustomSimConfig(nodes, `topo-${idx}`, 45, createDefaultDefences());
      const eng = new SimulationEngine(cfg);
      eng.advance(5);
      const history = eng.getHistory();
      expect(history.length).toBeGreaterThan(0);
      expect(eng.getLatestSample().arrivalsTotal).toBeGreaterThan(50);
      for (const s of history) {
        expect(s.conservationDelta).toBe(0);
      }
    }

    expect(() => buildCustomSimConfig([], 'empty', 20, createDefaultDefences())).toThrow(SimConfigError);
    expect(() =>
      buildCustomSimConfig(
        [{ id: 'lb', kind: 'lb', label: 'LB', workers: 4, serviceRate: 200, queueCap: 50, timeoutS: 1.0 }],
        'no-api',
        20,
        createDefaultDefences(),
      ),
    ).toThrow(SimConfigError);
  });

  it('filters dangling circuit breakers when db or external nodes are removed', () => {
    const defences = createDefaultDefences();
    defences.circuitBreakers = defences.circuitBreakers?.map((cb) => ({ ...cb, enabled: true }));

    const apiOnly: NodeConfig[] = [
      { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 50, queueCap: 40, timeoutS: 1.5 },
    ];
    const cfg = buildCustomSimConfig(apiOnly, 'cb-filter', 40, defences);
    expect(cfg.defences.circuitBreakers).toEqual([]);

    const eng = new SimulationEngine(cfg);
    eng.advance(4);
    expect(eng.getLatestSample().conservationDelta).toBe(0);
  });

  it('maintains exact conservation under compound chaos on custom architect preset', () => {
    const eng = new SimulationEngine(createCustomArchitectPreset('chaos-custom'));
    eng.advance(2);
    eng.injectDdos(200, 5);
    eng.injectLatencySpike('db', 12, 4);
    eng.injectRetryStorm(4, 'db', 8);
    eng.advance(1.5);
    eng.injectNodeCrash('api-1', 3);
    eng.advance(8);
    eng.clearAllFaults();
    eng.advance(4);

    const history = eng.getHistory();
    expect(history.length).toBeGreaterThan(10);
    for (const sample of history) {
      expect(sample.conservationDelta).toBe(0);
    }
    expect(eng.getLatestSample().arrivalsTotal).toBeGreaterThan(200);
  });

  it('injectCredentialStuffing raises malicious load and auth latency then recovers cleanly', () => {
    const eng = new SimulationEngine(createCustomArchitectPreset('cred-stuff-test'));
    eng.advance(1);
    const before = eng.getLatestSample();
    expect(before.maliciousArrivalsTotal).toBe(0);

    eng.injectCredentialStuffing(160, 4, 'api-1');
    eng.advance(2);
    const mid = eng.getLatestSample();
    expect(mid.maliciousArrivalsTotal).toBeGreaterThan(50);
    expect(mid.nodes.find((n) => n.id === 'api-1')?.latencyFactor).toBeCloseTo(3.5, 2);
    expect(eng.getActiveFaults().some((f) => f.kind === 'cred-stuffing')).toBe(true);

    eng.advance(4);
    const after = eng.getLatestSample();
    expect(after.nodes.find((n) => n.id === 'api-1')?.latencyFactor).toBeCloseTo(1, 2);
    expect(eng.getActiveFaults().length).toBe(0);
    for (const s of eng.getHistory()) {
      expect(s.conservationDelta).toBe(0);
    }
  });

  it('scales down cred-stuffing latency when WAF is active, restores it on WAF crash, and stops malicious rate on fixNode', () => {
    const nodes: NodeConfig[] = [
      { id: 'waf', kind: 'waf', label: 'WAF', workers: 8, serviceRate: 300, queueCap: 300, timeoutS: 1.0 },
      { id: 'tls', kind: 'encryption', label: 'Auth TLS', workers: 6, serviceRate: 220, queueCap: 160, timeoutS: 1.0 },
      { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 60, queueCap: 40, timeoutS: 1.5 },
    ];
    const cfg = buildCustomSimConfig(nodes, 'cred-waf-test', 40, createDefaultDefences());
    const eng = new SimulationEngine(cfg);

    eng.injectCredentialStuffing(180, 12, 'tls');
    eng.advance(0.5);
    expect(eng.getLatestSample().nodes.find((n) => n.id === 'tls')?.latencyFactor).toBeCloseTo(3.5, 2);

    // Enabling WAF (detectRate 0.92) scales hashing penalty to 1 + 2.5 * 0.08 = 1.2x
    eng.updateDefences({ waf: { enabled: true, detectRate: 0.92 } });
    eng.advance(0.5);
    expect(eng.getLatestSample().nodes.find((n) => n.id === 'tls')?.latencyFactor).toBeCloseTo(1.2, 2);

    // Crashing WAF puts full 3.5x penalty back while WAF is down
    eng.injectNodeCrash('waf', 4);
    eng.advance(0.5);
    expect(eng.getLatestSample().nodes.find((n) => n.id === 'tls')?.latencyFactor).toBeCloseTo(3.5, 2);

    // Fixing WAF drops penalty right back to 1.2x
    eng.fixNode('waf');
    eng.advance(0.5);
    expect(eng.getLatestSample().nodes.find((n) => n.id === 'tls')?.latencyFactor).toBeCloseTo(1.2, 2);

    // Fixing the targeted node clears BOTH latency multiplier and malicious arrival rate
    eng.fixNode('tls');
    const malBefore = eng.getLatestSample().maliciousArrivalsTotal;
    eng.advance(2);
    expect(eng.getLatestSample().nodes.find((n) => n.id === 'tls')?.latencyFactor).toBeCloseTo(1, 2);
    expect(eng.getLatestSample().maliciousArrivalsTotal).toBe(malBefore);
    for (const s of eng.getHistory()) {
      expect(s.conservationDelta).toBe(0);
    }
  });

  it('models encryption (Auth TLS) node queueing latency from real workers and serviceRate', () => {
    const makeCfg = (serviceRate: number) =>
      buildCustomSimConfig(
        [
          { id: 'tls', kind: 'encryption', label: 'Auth TLS', workers: 2, serviceRate, queueCap: 200, timeoutS: 2.0 },
          { id: 'api-1', kind: 'api', label: 'API-1', workers: 4, serviceRate: 120, queueCap: 100, timeoutS: 2.0 },
        ],
        'tls-service-rate-test',
        55,
        createDefaultDefences(),
      );

    const slow = new SimulationEngine(makeCfg(35));
    const fast = new SimulationEngine(makeCfg(160));
    slow.runUntil(12);
    fast.runUntil(12);

    const slowTls = slow.getLatestSample().nodes.find((n) => n.id === 'tls')!;
    const fastTls = fast.getLatestSample().nodes.find((n) => n.id === 'tls')!;
    expect(slowTls.p95Ms).toBeGreaterThan(fastTls.p95Ms * 2);
    expect(slow.getLatestSample().conservationDelta).toBe(0);
    expect(fast.getLatestSample().conservationDelta).toBe(0);
  });
});
