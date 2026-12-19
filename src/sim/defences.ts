import type { AutoScalerConfig, BreakerState, CircuitBreakerConfig, RateLimiterConfig } from './types';

/**
 * Continuous-time token bucket rate limiter.
 * Tokens refill linearly at ratePerS up to burst capacity.
 */
export class TokenBucket {
  private tokens: number;
  private lastRefillS: number;
  public config: RateLimiterConfig;

  constructor(config: RateLimiterConfig, startS = 0) {
    this.config = { ...config };
    this.tokens = config.burst;
    this.lastRefillS = startS;
  }

  public updateConfig(config: RateLimiterConfig, nowS: number): void {
    this.refill(nowS);
    this.config = { ...config };
    this.tokens = Math.min(this.tokens, config.burst);
  }

  public refill(nowS: number): void {
    if (nowS <= this.lastRefillS) return;
    const elapsed = nowS - this.lastRefillS;
    this.tokens = Math.min(this.config.burst, this.tokens + elapsed * this.config.ratePerS);
    this.lastRefillS = nowS;
  }

  public tryConsume(nowS: number): boolean {
    this.refill(nowS);
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  public fillRatio(nowS: number): number {
    this.refill(nowS);
    return this.config.burst > 0 ? Math.max(0, Math.min(1, this.tokens / this.config.burst)) : 0;
  }
}

interface OutcomeSample {
  timeS: number;
  ok: boolean;
}

export interface BreakerTransition {
  from: BreakerState;
  to: BreakerState;
  reason: string;
}

/**
 * Sliding-window three-state circuit breaker (CLOSED -> OPEN -> HALF_OPEN -> CLOSED/OPEN).
 */
export class CircuitBreaker {
  public config: CircuitBreakerConfig;
  private state: BreakerState = 'CLOSED';
  private openedAtS = 0;
  private window: OutcomeSample[] = [];
  private windowHead = 0;
  private windowFailures = 0;
  private probesStarted = 0;
  private probesCompleted = 0;
  private probeSuccesses = 0;

  constructor(config: CircuitBreakerConfig) {
    this.config = { ...config };
  }

  public getState(): BreakerState {
    return this.state;
  }

  public openRemainingS(nowS: number): number {
    if (this.state !== 'OPEN') return 0;
    return Math.max(0, this.config.openS - (nowS - this.openedAtS));
  }

  public updateConfig(config: CircuitBreakerConfig): void {
    const wasEnabled = this.config.enabled;
    this.config = { ...config };
    if (!config.enabled || !wasEnabled) {
      this.reset();
    }
  }

  public reset(): void {
    this.state = 'CLOSED';
    this.openedAtS = 0;
    this.window = [];
    this.windowHead = 0;
    this.windowFailures = 0;
    this.probesStarted = 0;
    this.probesCompleted = 0;
    this.probeSuccesses = 0;
  }

  /**
   * Checks whether a request is allowed through the breaker.
   * Returns whether admitted plus any state transition triggered (e.g. OPEN -> HALF_OPEN).
   */
  public allow(nowS: number): { allowed: boolean; isProbe: boolean; transition?: BreakerTransition } {
    if (!this.config.enabled) {
      return { allowed: true, isProbe: false };
    }

    if (this.state === 'CLOSED') {
      return { allowed: true, isProbe: false };
    }

    if (this.state === 'OPEN') {
      if (nowS - this.openedAtS >= this.config.openS) {
        this.state = 'HALF_OPEN';
        this.probesStarted = 1;
        this.probesCompleted = 0;
        this.probeSuccesses = 0;
        return {
          allowed: true,
          isProbe: true,
          transition: {
            from: 'OPEN',
            to: 'HALF_OPEN',
            reason: `Cooldown elapsed (${this.config.openS.toFixed(1)}s); sending ${this.config.probes} probes`,
          },
        };
      }
      return { allowed: false, isProbe: false };
    }

    // HALF_OPEN: admit only up to configured probe budget.
    if (this.probesStarted < this.config.probes) {
      this.probesStarted += 1;
      return { allowed: true, isProbe: true };
    }
    return { allowed: false, isProbe: false };
  }

  /**
   * Records a completed call outcome and returns a transition if the breaker tripped/recovered.
   */
  public record(nowS: number, ok: boolean, isProbe: boolean): BreakerTransition | undefined {
    if (!this.config.enabled) return undefined;

    if (this.state === 'HALF_OPEN') {
      if (!isProbe) return undefined;
      this.probesCompleted += 1;
      if (ok) this.probeSuccesses += 1;
      if (this.probesCompleted >= this.config.probes) {
        if (this.probeSuccesses * 2 > this.config.probes) {
          this.state = 'CLOSED';
          this.clearWindow();
          return {
            from: 'HALF_OPEN',
            to: 'CLOSED',
            reason: `Probes succeeded (${this.probeSuccesses}/${this.config.probes})`,
          };
        }
        this.state = 'OPEN';
        this.openedAtS = nowS;
        return {
          from: 'HALF_OPEN',
          to: 'OPEN',
          reason: `Probes failed (${this.probeSuccesses}/${this.config.probes} ok); re-opened`,
        };
      }
      return undefined;
    }

    if (this.state === 'CLOSED') {
      this.window.push({ timeS: nowS, ok });
      if (!ok) this.windowFailures += 1;
      this.pruneWindow(nowS);

      const count = this.window.length - this.windowHead;
      if (count >= this.config.minRequests) {
        const rate = this.windowFailures / count;
        if (rate >= this.config.errorRate) {
          this.state = 'OPEN';
          this.openedAtS = nowS;
          return {
            from: 'CLOSED',
            to: 'OPEN',
            reason: `Error rate ${(rate * 100).toFixed(0)}% >= ${(this.config.errorRate * 100).toFixed(0)}% over ${count} reqs`,
          };
        }
      }
    }

    return undefined;
  }

  private pruneWindow(nowS: number): void {
    const cutoff = nowS - this.config.windowS;
    while (this.windowHead < this.window.length) {
      const sample = this.window[this.windowHead]!;
      if (sample.timeS >= cutoff) break;
      if (!sample.ok) this.windowFailures -= 1;
      this.windowHead += 1;
    }
    // Compact periodically so the backing array stays bounded over long runs.
    if (this.windowHead > 256 && this.windowHead * 2 >= this.window.length) {
      this.window = this.window.slice(this.windowHead);
      this.windowHead = 0;
    }
  }

  private clearWindow(): void {
    this.window = [];
    this.windowHead = 0;
    this.windowFailures = 0;
  }
}

export type ScalerDecision = 'scale-up' | 'scale-down' | 'none';

/**
 * Hysteresis auto-scaler: requires sustained pressure before scaling up/down
 * and enforces a cooldown window to prevent flapping.
 */
export class AutoScaler {
  public config: AutoScalerConfig;
  private highSinceS: number | null = null;
  private lowSinceS: number | null = null;
  private lastActionS = -Infinity;

  constructor(config: AutoScalerConfig) {
    this.config = { ...config };
  }

  public updateConfig(config: AutoScalerConfig): void {
    this.config = { ...config };
    if (!config.enabled) {
      this.highSinceS = null;
      this.lowSinceS = null;
    }
  }

  public evaluate(
    nowS: number,
    avgQueueFill: number,
    activeNodes: number,
    bootingNodes: number,
  ): ScalerDecision {
    if (!this.config.enabled) {
      this.highSinceS = null;
      this.lowSinceS = null;
      return 'none';
    }

    if (nowS - this.lastActionS < this.config.cooldownS) {
      return 'none';
    }

    const effectiveNodes = activeNodes + bootingNodes;

    if (avgQueueFill >= this.config.upAbove) {
      this.lowSinceS = null;
      if (this.highSinceS === null) {
        this.highSinceS = nowS;
      }
      if (nowS - this.highSinceS >= this.config.upHoldS && effectiveNodes < this.config.maxNodes) {
        this.highSinceS = null;
        this.lastActionS = nowS;
        return 'scale-up';
      }
    } else {
      this.highSinceS = null;
    }

    if (avgQueueFill <= this.config.downBelow) {
      if (this.lowSinceS === null) {
        this.lowSinceS = nowS;
      }
      if (nowS - this.lowSinceS >= this.config.downHoldS && activeNodes > this.config.minNodes) {
        this.lowSinceS = null;
        this.lastActionS = nowS;
        return 'scale-down';
      }
    } else {
      this.lowSinceS = null;
    }

    return 'none';
  }
}
