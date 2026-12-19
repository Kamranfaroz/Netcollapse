# NetCollapse Architecture

One-page technical map of **NetCollapse** (Code Olympics Winter Championship 2026 · **Freestyle** lane).

## 1. Module Boundaries

```text
src/
├── sim/        Pure TypeScript discrete-event simulation engine (ZERO React, DOM, Date.now, Math.random)
├── scenarios/  JSON incident definitions, runtime schema validator, 3-timeline counterfactual grader & post-mortem exporter
├── replay/     Offline HAR 1.2 & JSON access-log parser with size/entry/XSS hardening
└── ui/         React 18 + hand-drawn SVG schematic, 16-bit pixel mascots, Web Audio chiptune SFX
```

## 2. Core Simulation Physics (`src/sim/`)

- **Deterministic Event Loop (`heap.ts`, `engine.ts`):** Binary min-heap priority queue ordered by `(timeS, seq)` so floating-point timestamp ties break deterministically across all JS runtimes.
- **Seeded PRNG (`prng.ts`):** FNV-1a normalizer maps any string or finite numeric seed into a non-zero `uint32` feeding `mulberry32`. Inverse-transform sampling generates `Exp(rate)` inter-arrivals and service times.
- **Dual Execution Modes:**
  - `single-node`: Exact $M/M/1$ and $M/M/c$ queueing node with continuous time-weighted occupancy integration ($\int N(t)\,dt$) for analytical validation of $L = \frac{\rho}{1-\rho}$, $W = \frac{1}{\mu-\lambda}$, and Little's Law ($L = \lambda W$).
  - `pipeline`: Multi-hop architecture (`Source → DNS → WAF → Token Bucket → LB → API Pool → Cache → DB / External`). API workers synchronously hold their worker slot while awaiting downstream calls up to `timeoutS`. If an API caller times out, its worker releases immediately while already-dispatched downstream DB/External work keeps running as realistic **zombie work**.
- **Defences (`defences.ts`):**
  - **Token Bucket:** Continuous-time linear refill capped at `burst`.
  - **Circuit Breaker:** Three-state sliding-window machine (`CLOSED → OPEN → HALF_OPEN → CLOSED/OPEN`) with `minRequests` gate and majority-pass probe recovery.
  - **Auto-Scaler:** Hysteresis hold windows (`upHoldS`, `downHoldS`), `spinUpS` boot delay, `cooldownS` anti-flapping, and **graceful `DRAINING`** so active requests never drop on scale-down.
  - **Singleflight Cache Coalescing:** Leader-election refill; if the leader times out or fails at DB, `cacheFillInFlight` still clears and remaining waiters flush cleanly (zero deadlocks).
- **Exact Conservation Invariant:** Every user request increments `arrivalsTotal` and `inFlight` once on entry and settles once into `succeededTotal`, `failedTotal`, or `droppedTotal` (`429` or WAF `blocked`). Every 0.5s `MetricSample` records `conservationDelta === 0`.

## 3. Honesty Rule & 60fps Rendering (`src/ui/`)

- **Single-Table Stress Mapping (`stress.ts`):** `stress = clamp(max(queueFill, (p95 / baselineP95 - 1) / 4, errorRate / 0.2))`. Drives 4-tier sprite recoloring (Signature → Amber `WARN` → Blazing Red `CRIT` → Charcoal `BROKEN`), sweat droplets (`floor(stress * 5)`), stepped tremor (`stress^2 * 3px` above `0.5`), API worker LEDs, cache TTL segments, and speech bubbles.
- **Zero 60Hz React Re-Renders for Packets (`StageCanvas.tsx`):** A pre-allocated SVG `<rect>` pool (capped at 60/edge) is mutated directly via `transform` inside `requestAnimationFrame`. React HUD state syncs on a `15 Hz` throttle; tab background `dt` is clamped to `<= 0.1s`.
- **Offline Procedural Audio (`sfx.ts`):** Web Audio API synthesizes 8 mascot hover textures, 8 tap SFX, and 4 load-level cues with zero external audio files.

## 4. Counterfactual Incident Grading (`src/scenarios/`)

When an incident finishes, `evaluateIncident()` runs **two headless shadow simulations on the exact same seed**:
1. **Do-Nothing Baseline** → yields true **Revenue Saved** (`baselineLoss - actualLoss`).
2. **Day-0 Hardened** (permanent fix applied at `T+0s`) → grades **Hardening (A–F)** by reduction in peak error rate and latency.

Composite scoring weights: Availability (35%), Latency SLO Compliance (20%), Revenue Saved Ratio (20%), Time to Recover (15%), Hardening Grade (10%). Post-mortem Markdown/JSON exports contain zero timestamps from `Date.now()`, making them bitwise deterministic per seed.
