# NetCollapse

> **Chaos engineering you can see — backed by a mathematically verified discrete-event queueing engine.**

**Code Olympics Winter Championship 2026 · Lane: Freestyle**

---

## Why NetCollapse Exists

Most architecture diagrams are static boxes. Most "system design simulators" are either decorative animations on random timers or abstract spreadsheets that never let you *feel* a cascading failure.

**NetCollapse** turns a real distributed web architecture into a cast of expressive 16-bit pixel hardware characters (`SRC`, `DNS`, `WAF`, `LB`, `API`, `Cache`, `DB`, `External`) running directly on top of a **pure, deterministic discrete-event simulation engine** (`src/sim/`). When a hot cache expires or a third-party payment API slows from `50ms` to `3s`, workers visibly saturate, sweat drops appear, characters overheat into amber `WARN` and blazing red `CRIT`, circuit breakers slam shut, and **your fixes are graded by re-simulating alternate causal timelines on the exact same PRNG seed.**

Zero decorative timers. Zero scripted quiz outcomes. Zero network calls. Zero external fonts or CDNs.

---

## Quick Start

Requires **Node.js >= 20** (tested on Node 24; see `.nvmrc`).

```bash
# 1. Install pinned dependencies
npm install

# 2. Run the app locally (fully offline)
npm run dev

# 3. Typecheck, run the full validation suite, and build
npm run typecheck
npm test
npm run build
```

Production build outputs to `dist/` with `base: './'` so it runs cleanly from any static host or GitHub Pages.

---

## Three Modes

1. **Sandbox:** Pick from 3 architecture presets (`ecommerce-checkout`, `payment-gateway`, `read-heavy-catalog`), inject live faults (**DDoS Bot Flood**, **Retry Storm**, **DB/Payment Latency Spike**, **Node Crash**, **Expire Hot Cache**), toggle live defences (**Token Bucket Rate Limiter**, **WAF**, **Circuit Breakers**, **Auto-Scaler**, **Singleflight Cache Coalescing**, **Client Retry Policy**), click any mascot to inspect live internals, and watch hand-drawn SVG sparklines + the event timeline.
2. **Incident Commander:** Play 3 realistic outages (**Midnight Flash Sale**, **Botnet Credential Flood**, **Flaky Payment API**). The sim pauses automatically at the real metric trigger, lets you pick an **Immediate Fix** and a **Permanent Fix**, resumes live, and finishes with a **3-Timeline Counterfactual Debrief** (*Do-Nothing Baseline* vs. *Your Response* vs. *Day-0 Hardened*) plus deterministic **Markdown** and **JSON** post-mortem exports.
3. **Offline Traffic Replay:** Drop a browser-exported `.har` (HAR 1.2) file or JSON access log (or click one of the two bundled sample traces in `examples/`). Requests replay locally as packets through the character graph. *(Note: browsers cannot observe another website's live backend traffic, so replay operates strictly on exported files.)*

**Controls:** `Space` Play/Pause · `.` Step +0.5s · `R` Reset · Click any mascot for live node inspector & pixel animation/SFX · Toggle `BUB` (speech bubbles), `FX` (motion), and `SFX` (procedural Web Audio chiptune effects).

---

## Correctness Evidence (Measured Numbers)

Every claim is backed by an executable Vitest test run via `npm test`.

### M/M/1 Analytical Validation (`src/sim/__tests__/mm1.test.ts`)

Single worker, Poisson arrivals, exponential service (`mu = 100 req/s`), warm-up discarded, averaged across 8–12 independent seeds:

| Utilization (`rho`) | Theory `L` | Measured `L` | Error `L` | Theory `W` (ms) | Measured `W` (ms) | Error `W` | Tolerance |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `0.30` | `0.4286` | `0.4325` | `0.92%` | `14.29` | `14.39` | `0.74%` | `5%` |
| `0.50` | `1.0000` | `0.9977` | `0.23%` | `20.00` | `19.94` | `0.28%` | `5%` |
| `0.70` | `2.3333` | `2.3280` | `0.23%` | `33.33` | `33.34` | `0.03%` | `5%` |
| `0.85` | `5.6667` | `5.7848` | `2.09%` | `66.67` | `67.91` | `1.86%` | `10%` |

### Incident Commander 25-Seed Balance Proof (`src/scenarios/__tests__/scenarios.test.ts`)

Unscripted counterfactual runs across 25 distinct PRNG seeds (`judge-seed-1`..`judge-seed-25`):

| Scenario | Good Response | Bad Response | Avg Good | Avg Bad | Win Rate |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `midnight-flash-sale` | Rate limit (`170 rps`) + coalesce + backoff + DB breaker | Double API (`2→4`) + blind retries (`×4`) | `77.7` | `70.7` | `22 / 25` |
| `botnet-flood` | WAF (`94–97%`) + edge limiter + backoff | Scale API (`2→6`), no edge filter | `96.3` | `70.4` | `25 / 25` |
| `flaky-payment-api` | Circuit breaker + `500ms` timeout + backoff | Raise timeout (`4s`) + blind retries (`×4`) | `47.2` | `33.9` | `25 / 25` |

*(Why `22/25` rather than `25/25` on `midnight-flash-sale`: on 3 rare Poisson seeds, aggressive `4×` zero-delay blind retries squeaked out ~`4%` higher raw order completion once the cache warmed, while still suffering worse p95 SLO compliance and Grade `F` hardening. We report that trade-off honestly rather than scripting the outcome.)*

### Additional Automated Proof Suites (`npm test`)

- **Little's Law (`littles-law.test.ts`):** `L = lambda * W` verified on M/M/1, M/M/4, and the full multi-hop `ecommerce-checkout` pipeline.
- **Exact User-Request Conservation (`conservation.test.ts`):** `arrivals === succeeded + failed + dropped + inFlight` (`conservationDelta === 0`) asserted at **every 0.5s sample** under simultaneous DDoS, latency spike, node crash, retry storm, cache expiry, and auto-scaling.
- **Determinism (`determinism.test.ts`):** Same seed + config + fault schedule produces bitwise-identical metric arrays and event logs.
- **Retry Amplification (`retry-amplification.test.ts`):** Blind retries match `(1 - p^(r+1)) / (1 - p)` within 3% across `p in {0.2, 0.5, 0.8}`, `r in {1, 2, 3}`.
- **Token Bucket (`rate-limiter.test.ts`):** Initial burst admitted; long-run admitted throughput strictly `<= ratePerS` under 10× overload.
- **Circuit Breaker (`circuit-breaker.test.ts`):** Covers `CLOSED → OPEN`, fast-fail during `openS`, `OPEN → HALF_OPEN`, `HALF_OPEN → CLOSED`, and `HALF_OPEN → OPEN` re-trip on probe failure.
- **Cache Stampede (`cache-stampede.test.ts`):** Burst of DB queries without coalescing vs. **exact 1 DB query** with singleflight coalescing, plus leader-failure flush (zero deadlocks, zero conservation drift).
- **Auto-Scaler (`autoscaler.test.ts`):** Hysteresis hold windows (`upHoldS`, `downHoldS`), cooldown anti-flapping, and zero-drop graceful `DRAINING`.
- **Config & Seed Validation (`validate.test.ts`):** Rejects `NaN`, `Infinity`, negative rates, `workers: 0`, bad bounds, and unknown node IDs with `SimConfigError`.
- **Incident Scenarios (`scenarios.test.ts`):** Strict runtime JSON schema validation, **25-seed balance verification** comparing good vs. bad engineering choices, and deterministic Markdown/JSON post-mortem exports.
- **HAR/JSON Replay Hardening (`parser.test.ts`):** Rejects empty, malformed, unsupported, and `>10 MB` payloads; sanitizes negative HAR timings, `status: 0`, control characters, and query strings; truncates safely at 50,000 entries.
- **UI Stress Mapping (`stress.test.ts`):** Exact formula tests for all 4 tiers (`nominal`, `elevated`, `critical`, `broken`), sweat counts, shake threshold (`> 0.5`), and preset loading.

---

## Architecture & Key Decisions

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full one-page diagram.

- **Pure Engine Isolation:** `src/sim/` has zero React, DOM, `Date.now()`, or `Math.random()` imports.
- **Zero Extra Runtime Dependencies:** Only `react` and `react-dom` (`18.3.1`). All graphs, sparklines, pixel sprites, and Web Audio SFX are hand-written.
- **Synchronous Worker Blocking + Zombie Work:** API workers hold their slot while waiting on DB/External calls; on timeout, the caller releases while downstream work keeps occupying its downstream worker — reproducing real metastable cascades organically.
- **60fps Pooled SVG Packets:** Packets animate via a pre-allocated SVG `<rect>` pool mutated directly in `requestAnimationFrame` (zero 60Hz React re-renders).
- **Honest Visuals:** `stress = clamp(max(queueFill, (p95 / baselineP95 - 1) / 4, errorRate / 0.2))`. Every ring color, sweat drop, tremor, LED, TTL segment, and speech bubble derives directly from live state.

---

## Edge Cases Covered vs. Not Covered

**Covered:**
- Timestamp ties in the event queue (broken deterministically by monotonic integer `seq`)
- Weird PRNG seeds (`0`, `""`, negative numbers, floats, arbitrary strings) via FNV-1a normalization
- Background-tab `requestAnimationFrame` spikes (`dt` clamped to `<= 0.1s`)
- Leader failure or waiter timeout during singleflight cache coalescing (no deadlock)
- In-flight requests on scale-down (`DRAINING` state prevents drops)
- Real-world HAR quirks (negative `timings`, `status: 0`, unsorted entries, >10 MB files, control characters, query-string stripping)
- Reduced motion (`prefers-reduced-motion` + manual `FX` kill switch) and keyboard navigation (`Space`, `.`, `R`, focus indicators)

**Not Covered (Honest Model Limits):**
- NetCollapse is an **educational teaching simulator**, not a capacity prediction tool for any specific production deployment.
- Single-region topology (no cross-AZ network partitions, DNS TTL propagation delays, TCP slow-start, or JVM/Go GC pauses).
- Exponential service times approximate memoryless work; real DB queries and batch jobs are often heavy-tailed (lognormal/Pareto).
- No distributed consensus (Raft/Paxos) or database replication lag modeling.
- Browser replay mode cannot capture live external traffic due to browser sandboxing.

---

## Prior Art & Honest Comparison

- **[samwho.dev](https://samwho.dev/load-balancing/)** — Best-in-class interactive visual essays for single concepts (load balancing, memory allocation). NetCollapse extends that intuition into compound end-to-end failure chains with live defences and counterfactual grading.
- **Netflix Vizceral** — Real-time WebGL traffic topology visualizer driven by external telemetry streams. NetCollapse runs a self-contained analytical discrete-event engine in the browser with no backend required.
- **SystemDesignSimulator / GraphFlow** — Interactive architecture playgrounds. NetCollapse differentiates via diegetic character-level telemetry, formal M/M/1 + Little's Law + conservation verification tests, and deterministic 3-timeline counterfactual incident scoring.

---

## AI Tools Disclosure

Built with AI coding assistance (Antigravity / Gemini) for scaffolding, pure TypeScript DES engine implementation, Vitest suite generation, SVG pixel-sprite authoring, procedural Web Audio synthesis, and UI layout refinement. All architectural choices, physics rules, mathematical tolerances, mascot aesthetics, SFX direction, and commit gates were directed, reviewed, and verified locally.
