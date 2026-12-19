import { describe, expect, it } from 'vitest';
import { createSingleNodePreset, SimulationEngine } from '../index';

describe('Retry Amplification', () => {
  it('matches analytical E[attempts] = (1 - p^(r+1)) / (1 - p) for blind retries', () => {
    const cases = [
      { p: 0.2, r: 2 },
      { p: 0.5, r: 3 },
      { p: 0.8, r: 3 },
      { p: 0.5, r: 1 },
    ];

    for (const { p, r } of cases) {
      const expected = (1 - p ** (r + 1)) / (1 - p);
      const engine = new SimulationEngine(
        createSingleNodePreset({
          seed: `retry-${p}-${r}`,
          arrivalRate: 40,
          serviceRate: 1000,
          workers: 8,
          queueCap: 10_000,
          timeoutS: 1000,
          failRate: p,
          defences: {
            retry: { policy: 'blind', maxRetries: r, baseS: 0 },
          },
        }),
      );
      engine.runUntil(120);
      const latest = engine.getLatestSample();
      const finished = latest.succeededTotal + latest.failedTotal + latest.droppedTotal;
      expect(finished).toBeGreaterThan(4000);
      // Include only completed requests' attempts (approx exact when inFlight << finished).
      const measured = latest.totalAttempts / finished;
      const relErr = Math.abs(measured - expected) / expected;
      expect(relErr, `p=${p}, r=${r}: measured=${measured.toFixed(4)} expected=${expected.toFixed(4)}`).toBeLessThan(0.03);
    }
  });
});
