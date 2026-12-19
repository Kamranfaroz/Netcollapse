import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from '../index';

describe('Circuit Breaker State Machine', () => {
  const cfg = {
    enabled: true,
    targetNodeId: 'db',
    windowS: 10,
    errorRate: 0.5,
    minRequests: 4,
    openS: 5,
    probes: 3,
  };

  it('transitions CLOSED -> OPEN when error rate exceeds threshold after minRequests', () => {
    const cb = new CircuitBreaker(cfg);
    expect(cb.getState()).toBe('CLOSED');

    expect(cb.record(1, false, false)).toBeUndefined();
    expect(cb.record(1.1, false, false)).toBeUndefined();
    expect(cb.record(1.2, true, false)).toBeUndefined();
    // 4th request makes 3/4 = 75% failures >= 50%
    const trip = cb.record(1.3, false, false);
    expect(trip?.from).toBe('CLOSED');
    expect(trip?.to).toBe('OPEN');
    expect(cb.getState()).toBe('OPEN');
  });

  it('fast-fails while OPEN and transitions OPEN -> HALF_OPEN after openS', () => {
    const cb = new CircuitBreaker(cfg);
    for (let i = 0; i < 4; i += 1) cb.record(0, false, false);
    expect(cb.getState()).toBe('OPEN');

    const denied = cb.allow(4.9);
    expect(denied.allowed).toBe(false);
    expect(cb.getState()).toBe('OPEN');

    const probe1 = cb.allow(5.0);
    expect(probe1.allowed).toBe(true);
    expect(probe1.isProbe).toBe(true);
    expect(probe1.transition?.from).toBe('OPEN');
    expect(probe1.transition?.to).toBe('HALF_OPEN');
    expect(cb.getState()).toBe('HALF_OPEN');
  });

  it('limits concurrent probes in HALF_OPEN and closes when majority succeed', () => {
    const cb = new CircuitBreaker(cfg);
    for (let i = 0; i < 4; i += 1) cb.record(0, false, false);

    expect(cb.allow(5.0).allowed).toBe(true);
    expect(cb.allow(5.1).allowed).toBe(true);
    expect(cb.allow(5.2).allowed).toBe(true);
    // 4th request exceeds probes=3
    expect(cb.allow(5.3).allowed).toBe(false);

    expect(cb.record(5.4, true, true)).toBeUndefined();
    expect(cb.record(5.5, false, true)).toBeUndefined();
    const closeTr = cb.record(5.6, true, true);
    expect(closeTr?.from).toBe('HALF_OPEN');
    expect(closeTr?.to).toBe('CLOSED');
    expect(cb.getState()).toBe('CLOSED');
  });

  it('re-opens from HALF_OPEN -> OPEN when probes fail', () => {
    const cb = new CircuitBreaker(cfg);
    for (let i = 0; i < 4; i += 1) cb.record(0, false, false);

    expect(cb.allow(5.0).allowed).toBe(true);
    expect(cb.allow(5.1).allowed).toBe(true);
    expect(cb.allow(5.2).allowed).toBe(true);

    expect(cb.record(5.4, false, true)).toBeUndefined();
    expect(cb.record(5.5, true, true)).toBeUndefined();
    const reopenTr = cb.record(5.6, false, true);
    expect(reopenTr?.from).toBe('HALF_OPEN');
    expect(reopenTr?.to).toBe('OPEN');
    expect(cb.getState()).toBe('OPEN');
    // Reset cooldown timer from re-open time (5.6)
    expect(cb.allow(10.0).allowed).toBe(false);
    expect(cb.allow(10.7).allowed).toBe(true);
  });
});
