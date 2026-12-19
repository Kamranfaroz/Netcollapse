import { describe, expect, it } from 'vitest';
import { createSingleNodePreset, SimulationEngine, TokenBucket } from '../index';

describe('Token Bucket Rate Limiter', () => {
  it('admits initial burst and bounds long-run rate strictly <= refill rate', () => {
    const bucket = new TokenBucket({ enabled: true, ratePerS: 50, burst: 20 }, 0);
    let initialAdmitted = 0;
    for (let i = 0; i < 40; i += 1) {
      if (bucket.tryConsume(0)) initialAdmitted += 1;
    }
    expect(initialAdmitted).toBe(20);

    // Over 10 seconds at huge overload, admitted <= burst + rate * duration.
    let totalAdmitted = initialAdmitted;
    for (let ms = 1; ms <= 10_000; ms += 1) {
      if (bucket.tryConsume(ms / 1000)) totalAdmitted += 1;
    }
    expect(totalAdmitted).toBeLessThanOrEqual(20 + 50 * 10);
    expect(totalAdmitted).toBeGreaterThanOrEqual(20 + 50 * 10 - 1);
  });

  it('bounds admitted engine throughput under 10x overload', () => {
    const ratePerS = 60;
    const burst = 15;
    const durationS = 30;

    const engine = new SimulationEngine(
      createSingleNodePreset({
        seed: 'bucket-overload',
        arrivalRate: 600,
        serviceRate: 1000,
        workers: 4,
        queueCap: 1000,
        timeoutS: 10,
        defences: {
          rateLimiter: { enabled: true, ratePerS, burst },
          retry: { policy: 'none', maxRetries: 0, baseS: 0 },
        },
      }),
    );

    engine.runUntil(durationS);
    const s = engine.getLatestSample();
    const admitted = s.succeededTotal + s.failedTotal + s.inFlight;
    expect(admitted).toBeLessThanOrEqual(burst + ratePerS * durationS + 1);
    expect(s.rateLimitedTotal).toBeGreaterThan(10_000);
    expect(s.conservationDelta).toBe(0);
  });
});
