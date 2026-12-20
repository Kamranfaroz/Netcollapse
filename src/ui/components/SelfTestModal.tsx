import { useCallback, useEffect, useRef, useState } from 'react';
import { createSingleNodePreset, SimulationEngine } from '../../sim';

interface SelfTestRow {
  rho: number;
  theoryL: number;
  measL: number;
  errLPct: number;
  theoryWMs: number;
  measWMs: number;
  errWPct: number;
  maxDelta: number;
  tolPct: number;
  pass: boolean;
}

interface SelfTestResult {
  rows: SelfTestRow[];
  allPass: boolean;
  elapsedMs: number;
}

function runMm1SelfTest(seed: string): SelfTestResult {
  const t0 = performance.now();
  const mu = 100;
  const cases = [
    { rho: 0.3, seeds: 3, warmupS: 15, runS: 160, tol: 0.1 },
    { rho: 0.5, seeds: 3, warmupS: 15, runS: 180, tol: 0.1 },
    { rho: 0.7, seeds: 4, warmupS: 20, runS: 240, tol: 0.1 },
  ];

  const rows: SelfTestRow[] = cases.map((c) => {
    const lambda = mu * c.rho;
    const theoryL = c.rho / (1 - c.rho);
    const theoryWMs = (1 / (mu - lambda)) * 1000;
    let sumL = 0;
    let sumW = 0;
    let maxDelta = 0;

    for (let s = 1; s <= c.seeds; s += 1) {
      const engine = new SimulationEngine(
        createSingleNodePreset({
          seed: `${seed || 'default'}-${c.rho}-${s}`,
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
      sumW += stats.meanSojournS * 1000;
      for (const sample of engine.getHistory()) {
        maxDelta = Math.max(maxDelta, Math.abs(sample.conservationDelta));
      }
    }

    const measL = sumL / c.seeds;
    const measWMs = sumW / c.seeds;
    const errLPct = (Math.abs(measL - theoryL) / theoryL) * 100;
    const errWPct = (Math.abs(measWMs - theoryWMs) / theoryWMs) * 100;
    const tolPct = c.tol * 100;
    return {
      rho: c.rho,
      theoryL,
      measL,
      errLPct,
      theoryWMs,
      measWMs,
      errWPct,
      maxDelta,
      tolPct,
      pass: errLPct <= tolPct && errWPct <= tolPct && maxDelta === 0,
    };
  });

  return {
    rows,
    allPass: rows.every((r) => r.pass),
    elapsedMs: performance.now() - t0,
  };
}

export function SelfTestModal({ seed, onClose }: { seed: string; onClose: () => void }) {
  const [result, setResult] = useState<SelfTestResult | null>(null);
  const [error, setError] = useState<string>('');
  const [running, setRunning] = useState<boolean>(true);
  const timerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const execute = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(true);
    setError('');
    setResult(null);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      try {
        setResult(runMm1SelfTest(seed));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setRunning(false);
      }
    }, 16);
  }, [seed]);

  useEffect(() => {
    execute();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      window.removeEventListener('keydown', onKey);
    };
  }, [execute]);

  return (
    <div
      className="incident-overlay"
      style={{ position: 'fixed', zIndex: 220 }}
      role="dialog"
      aria-modal="true"
      aria-label="M/M/1 live self-test"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="selftest-modal">
        <div className="panel-row" style={{ marginBottom: 8 }}>
          <strong style={{ fontFamily: 'var(--mono)', fontSize: 12, letterSpacing: '0.1em', color: 'var(--ac-2)' }}>
            LIVE M/M/1 SELF-TEST &nbsp;·&nbsp; μ = 100 REQ/S &nbsp;·&nbsp; SEED: {seed || 'default'}
          </strong>
          <button type="button" className="sys-btn" style={{ height: 24 }} onClick={onClose}>
            ×
          </button>
        </div>
        <p style={{ fontSize: 12, color: 'var(--mute)', margin: '0 0 10px', lineHeight: 1.45 }}>
          Runs the real <code>SimulationEngine</code> in single-node M/M/1 mode right here in your browser
          and compares measured queue occupancy (L) and sojourn time (W) against exact queueing theory.
        </p>

        {error ? (
          <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--crit)', padding: '18px 0' }}>
            Self-test failed: {error}
          </div>
        ) : !result ? (
          <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--tx-2)', padding: '18px 0' }}>
            Running deterministic M/M/1 checks...
          </div>
        ) : (
          <>
            <table className="selftest-table tabular">
              <thead>
                <tr>
                  <th style={{ textTransform: 'none' }}>ρ</th>
                  <th>Theory L</th>
                  <th>Measured L</th>
                  <th>Err L</th>
                  <th>Theory W</th>
                  <th>Measured W</th>
                  <th>Err W</th>
                  <th>Δ</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.rho}>
                    <td>{r.rho.toFixed(2)}</td>
                    <td>{r.theoryL.toFixed(3)}</td>
                    <td>{r.measL.toFixed(3)}</td>
                    <td>{r.errLPct.toFixed(2)}%</td>
                    <td>{r.theoryWMs.toFixed(2)}ms</td>
                    <td>{r.measWMs.toFixed(2)}ms</td>
                    <td>{r.errWPct.toFixed(2)}%</td>
                    <td>{r.maxDelta}</td>
                    <td style={{ color: r.pass ? 'var(--ok)' : 'var(--crit)', fontWeight: 700 }}>
                      {r.pass ? 'PASS' : 'FAIL'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="panel-row" style={{ marginTop: 12 }}>
              <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: result.allPass ? 'var(--ok)' : 'var(--crit)' }}>
                {result.allPass ? 'ALL CHECKS PASSED' : 'CHECK FAILED'} &nbsp;·&nbsp; tol ≤10% (live quick run) &nbsp;·&nbsp; {result.elapsedMs.toFixed(0)} ms
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="sys-btn" disabled={running} onClick={execute}>
                  Re-run
                </button>
                <button type="button" className="sys-btn active" onClick={onClose}>
                  Close
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
