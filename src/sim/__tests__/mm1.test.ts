import { describe, expect, it } from 'vitest';
import { createSingleNodePreset, SimulationEngine } from '../index';

describe('M/M/1 Analytical Validation', () => {
  it('matches theoretical L = rho/(1-rho) and W = 1/(mu-lambda) across utilization levels', () => {
    const mu = 100;
    const cases = [
      { rho: 0.3, seeds: 8, warmupS: 20, runS: 220, tol: 0.05 },
      { rho: 0.5, seeds: 8, warmupS: 20, runS: 260, tol: 0.05 },
      { rho: 0.7, seeds: 10, warmupS: 30, runS: 420, tol: 0.05 },
      { rho: 0.85, seeds: 12, warmupS: 40, runS: 650, tol: 0.1 },
    ];

    const rows: string[] = [];
    rows.push('rho  | theory L | meas L   | err L  | theory W (ms) | meas W (ms) | err W  | tol');
    rows.push('-----|----------|----------|--------|---------------|-------------|--------|-----');

    for (const c of cases) {
      const lambda = mu * c.rho;
      const theoryL = c.rho / (1 - c.rho);
      const theoryW = 1 / (mu - lambda);

      let sumL = 0;
      let sumW = 0;

      for (let s = 1; s <= c.seeds; s += 1) {
        const engine = new SimulationEngine(
          createSingleNodePreset({
            seed: `mm1-${c.rho}-${s}`,
            arrivalRate: lambda,
            serviceRate: mu,
            workers: 1,
            queueCap: 100_000,
            timeoutS: 10_000,
            warmupS: c.warmupS,
          }),
        );
        engine.runUntil(c.runS);
        const stats = engine.getAnalyticalStats();
        sumL += stats.meanInSystem;
        sumW += stats.meanSojournS;
      }

      const measL = sumL / c.seeds;
      const measW = sumW / c.seeds;
      const errL = Math.abs(measL - theoryL) / theoryL;
      const errW = Math.abs(measW - theoryW) / theoryW;

      rows.push(
        `${c.rho.toFixed(2)} | ${theoryL.toFixed(4).padEnd(8)} | ${measL.toFixed(4).padEnd(8)} | ${(errL * 100).toFixed(2)}% | ${(theoryW * 1000).toFixed(2).padEnd(13)} | ${(measW * 1000).toFixed(2).padEnd(11)} | ${(errW * 100).toFixed(2)}% | ${(c.tol * 100).toFixed(0)}%`,
      );

      expect(errL, `rho=${c.rho} L error ${(errL * 100).toFixed(2)}%`).toBeLessThanOrEqual(c.tol);
      expect(errW, `rho=${c.rho} W error ${(errW * 100).toFixed(2)}%`).toBeLessThanOrEqual(c.tol);
    }

    console.log('\nM/M/1 Validation (mu = 100 req/s):\n' + rows.join('\n') + '\n');
  });
});
