<div align="center">
  <img src="docs/assets/hero-banner.png" alt="NetCollapse — Discrete-event distributed systems simulator with 16-bit pixel machines" width="100%" />
</div>

<p align="center">
  <strong>Code Olympics Winter Championship 2026 &nbsp;&middot;&nbsp; Lane: Freestyle</strong>
  <br />
  <a href="https://kamranfaroz.github.io/Netcollapse/"><strong>Live Demo</strong></a> &nbsp;&middot;&nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp;&middot;&nbsp;
  <a href="#live-views">Live Views</a> &nbsp;&middot;&nbsp;
  <a href="#five-modes">Modes</a> &nbsp;&middot;&nbsp;
  <a href="#the-16-bit-cast">Cast</a> &nbsp;&middot;&nbsp;
  <a href="#the-global-auditor-mascot">Mascot</a> &nbsp;&middot;&nbsp;
  <a href="#telemetry-and-graphs">Graphs</a> &nbsp;&middot;&nbsp;
  <a href="#measured-test-results">Benchmarks</a> &nbsp;&middot;&nbsp;
  <a href="#architecture-and-limits">Architecture</a>
</p>

---

## Why It Exists

Most system-design diagrams are static boxes with arrows. Most outage demos are either random animations or dry spreadsheets that never let you feel what happens when a database stalls or a botnet hits at midnight.

**NetCollapse** turns a real web stack into a cast of 16-bit pixel machines wired directly to a deterministic discrete-event queueing engine (`src/sim/`). Every sweat drop, warning color, tremor, circuit-breaker gate, speech bubble, and procedural chiptune cue comes straight from live simulation telemetry — no fake timers, no scripted quiz outcomes, no backend, no CDNs, and no external fonts.

---

## Quick Start

**Prerequisite:** **Node.js >= 20** (includes `npm`; tested on Node 24, see `.nvmrc`).

**Stack:** React 18.3 &middot; TypeScript 5.8 (strict) &middot; Vite 6.2 &middot; Vitest 3.0 — installed automatically by `npm install` (runtime dependencies are strictly `react` and `react-dom`).

```bash
npm install
npm run dev       # Start locally (100% offline)
```

Verify the full project from a clean checkout:

```bash
npm run typecheck
npm test          # 15 test files, 62 tests
npm run build     # Outputs static dist/ (base: './')
```

---
**Live Demo:** [Netcollapse](https://kamranfaroz.github.io/Netcollapse/) (runs 100% client-side in your browser — no login, no backend).
## Live Views

**Sandbox Lab** — live packets streaming across E-Commerce Checkout during an active `DB Latency Spike x25 / 12s`, with individual API worker-load bars, live sparklines, and timeline logging:

<p align="center">
  <img src="docs/assets/preview-sandbox.png" alt="NetCollapse Sandbox Lab running E-Commerce Checkout with live DB latency spike, packets, worker LED bars, and telemetry sparklines" width="100%" />
</p>

**Traffic Replay** — read-only playback of the bundled `messaging-cdn-trace.har` trace showing auto-inferred topology, `CDN EDGE` cache hits, `REDIRECT` hops, `MSG BROKER`, `AUTH TLS`, a blocked `STEALER`, and the synced request log dock:

<p align="center">
  <img src="docs/assets/preview-replay.png" alt="NetCollapse Traffic Replay playing messaging-cdn-trace.har with CDN Edge, Redirect, Msg Broker, Auth TLS, and WAF-blocked Stealer" width="100%" />
</p>

---

## Five Modes

Switch modes from the top-left Modes menu.

| Mode | Purpose | Highlights |
| :--- | :--- | :--- |
| **Sandbox Lab** | Free-form stress & chaos lab | 5 architectures (`E-Commerce Checkout`, `Messaging App`, `University Portal`, `Payment Gateway`, `Read-Heavy Catalog`), 7 fault injectors, 6 real defences, click-to-inspect live metrics (`workers`, `queue`, `p95`, `error rate`, `503 drops`), per-node slow/boost/fix/crash controls. |
| **Custom Architect** | Build and arrange your own stack | Add/remove `DNS`, `WAF`, `TLS`, `LB`, up to 6 `API` nodes, `Cache`, `Server`, `DB`, and `Payment`. Drag nodes or target attackers freely — invalid tier placement rattles red, glides back to a safe spot, and explains why. Exit confirmation guards unsaved edits. |
| **Guided Tour (`Learn`)** | Interactive walkthrough | Scenario-aware tour across all 5 apps where the Auditor visits each part, explains its role (including innocent `Source` vs. attackers and plaintext privacy risk), and offers safe live demos (`Send Bot Burst`, `Password Stealer`, `Scale to 4 Pods`, `Expire Cache`, `Slow DB/API`). |
| **Incident Commander** | Scored outage response drills | 6 outage scenarios that pause on real metric triggers for an **Immediate Fix** and **Permanent Fix**, play out your choices live, and grade against **Do-Nothing** and **Day-0 Hardened** shadow runs. Exports deterministic Markdown and JSON post-mortems. Exit guards protect active runs. |
| **Traffic Replay** | Read-only trace forensics | Drop any trace up to `10 MB` / `50,000` entries or pick 3 bundled samples (`checkout-outage.har`, `flash-sale-access-log.json`, `messaging-cdn-trace.har`). Timeline scrubber, `1x / 2x / 4x / 8x` playback, read-only inspection, and inferred topology with zero editing. |

---

## The 16-Bit Cast

<p align="center">
  <img src="docs/assets/cast-roster.png" alt="NetCollapse 16-bit pixel cast roster showing 10 infrastructure nodes, 4 stress tiers, Password Stealer, Evil Botnet, CDN Edge, and Redirect" width="100%" />
</p>

Every sprite has its own color signature, idle/hover/tap animations, and procedural Web Audio sound effect:

- **10 Hardware Nodes:** `Source` (innocent users and client retries), `DNS`, `WAF`, `Auth TLS`, `Load Balancer`, `API` (real live worker-load side bar), `Cache`, `Server / Broker`, `Database`, and `External (3rd Party)`.
- **Honest stress states:** nodes transition directly from nominal to amber `WARN` (sweat drops + tremor), blazing red `CRIT`, and `CRASH 503`. When `WAF`, `Auth TLS`, or `Cache` crashes or boots, its protection visuals drop immediately.
- **Evil Botnet:** crimson-horned evil twin of innocent `Source`, appearing separately during DDoS floods or `429` bursts so innocent users are never blamed for attacks.
- **Replay-Only Characters:** `CDN Edge` (static assets and cache hits) and `Redirect` (`3xx` chains), rendered only when the loaded trace actually contains them.

### Confidentiality vs. Availability (Password Stealer)

<p align="center">
  <img src="docs/assets/stealer-states.png" alt="Password Stealer three defense states: Unprotected crimson beam, Auth TLS encrypted spraying, and WAF blocked violet barrier" width="100%" />
</p>

---

## The Global Auditor Mascot

<p align="center">
  <img src="docs/assets/mascot-showcase.png" alt="The Global Auditor Mascot showing 3-plane depth rig, state badges, capabilities, and a teaser for uninvited visitors" width="100%" />
</p>

- **3D cursor-tracked rig** with 8 distinct entrance/exit styles (`warp`, `drop`, `peek`, and a few weirder ones).
- **Portal hopping and auto-dodge:** teleports cleanly instead of sliding over nodes, and moves clear of inspectors, quiz modals, docks, and replay logs. Fully draggable with a grounded shadow.
- **Tap controls:** click him to toggle `Pause / Play`, `BOOM`, or `Reset corner`. Pausing locks him exactly where you placed him.
- **BOOM launcher:** fires an oversized pixel rocket aimed toward the target node, shaking the stage and crashing it live in Sandbox/Custom. He is less cooperative in stricter modes — though in Guided Tour, pushing your luck might eventually pay off.
- **Live situational reactions:** reacts to node warnings/crashes, Password Stealer attacks (distinguishing missing/crashed Auth TLS, active TLS, and WAF blocks), Evil Botnet floods, and WAF toggles, with procedural pixel-voice blips (`BUB` / `FX` / `SFX` toggles in the top right; `SFX` is on by default after the first click and can be muted anytime). Hovering plays his hover animation without cutting off a line mid-sentence; once the full text is on screen, hovering swaps to a fresh remark. When the simulation or mascot is paused, the Auditor freezes cleanly, shows a `PAUSED` badge, disables `BOOM` and timed faults, and only plays hover animation until Play resumes.
- **Uninvited visitors:** keep watching while you play — the Auditor is not always alone, and he is quick to silence anyone who talks out of turn. Everything that drops in can be hovered, tapped, or dragged.

---

## Telemetry and Graphs

Every graph in NetCollapse is plotted directly from live `SimulationEngine` samples (`0.5s` interval) — zero decorative charts or pre-baked curves.

### Live HUD Sparklines and Event Timeline

The bottom dock tracks **Arrival Rate** (`total in · 0.5s`, with separate live `ok X/s` goodput readout so innocent `Source` traffic vs. total bot/retry arrivals stay distinct), **p95 Latency** (`ms`), **Error Rate** (`%`), **Revenue Loss** (cumulative `$`), and **Frustration** (`%`) alongside the live `03 Timeline` event feed. Colors shift automatically at warning and critical thresholds. In Sandbox mode, once a fault runs with any defence turned on, a faint dashed **`-- no def`** ghost baseline replays the exact same seed and fault schedule with defences off behind p95, Error Rate, and Rev Loss.

Click **`M/M/1`** in the top bar at any time to run a live in-browser queueing self-test directly against `SimulationEngine` (`ρ = 0.30, 0.50, 0.70`, `3 / 3 / 4` runs per tier, checking theory vs. measured `L`, `W`, and `Δ = 0`). Editing the **Seed** field highlights unapplied input (`RESET` switches to `APPLY`) and keeps that active seed synced across the live run, `-- no def` ghost baselines, and `M/M/1`.

<p align="center">
  <img src="docs/assets/telemetry-graphs.png" alt="Real 3840px UHD telemetry chart from midnight-flash-sale showing p95 latency overlay, arrival rate, decision trigger at T+29s, peak 1028ms, 4 sparklines, and live event timeline" width="100%" />
</p>

### 3-Timeline Counterfactuals and Analytical Validation

When an **Incident Commander** drill finishes, the grader runs two unscripted shadow simulations on the exact same PRNG seed: **Do-Nothing Baseline** (dashed red) and **Day-0 Hardened** (green), plotted right alongside **Your Run** (blue). The shaded gap shows avoided outage impact. Below, exact **M/M/1** queueing theory (`L = ρ / (1 - ρ)`) is compared directly against measured engine samples alongside the 25-seed balance strip and composite score weights.

<p align="center">
  <img src="docs/assets/counterfactual-graphs.png" alt="3840px UHD counterfactual comparison graphs for Credential Stuffing and Botnet Flood plus M/M/1 analytical curve and 25-seed balance chart" width="100%" />
</p>

---

## Traffic Replay Formats

Supported offline inputs (up to `10 MB` / `50,000` entries, with UTF-8 BOM stripping and UTC normalization):

- **HAR 1.2** (prefers `log.pages[0].title` over CDN frequency; detects extensionless CSS/JS via `mimeType`)
- **JSON** arrays, wrapped log objects, and single structured app logs (maps `level: "error"` / `"warn"`)
- **NDJSON / JSONL**, **CSV**, **Nginx / Apache CLF**, and **timestamped plain-text logs**
- **Strict non-log rejection:** unrelated business JSON (such as product orders, project lists, or schema catalogs) throws a clear `UNSUPPORTED_FORMAT` error instead of fabricating bogus `200 OK` requests.

---

## Measured Test Results

Run `npm test` to reproduce every number locally (**15 test files, 62 tests passed**).

### M/M/1 Analytical Validation (`src/sim/__tests__/mm1.test.ts`)

Single worker, Poisson arrivals, exponential service (`μ = 100 req/s`), warm-up discarded:

| Utilization (`ρ`) | Theory `L` | Measured `L` | Error `L` | Theory `W` (ms) | Measured `W` (ms) | Error `W` | Tolerance |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `0.30` | `0.4286` | `0.4325` | `0.92%` | `14.29` | `14.39` | `0.74%` | `5%` |
| `0.50` | `1.0000` | `0.9977` | `0.23%` | `20.00` | `19.94` | `0.28%` | `5%` |
| `0.70` | `2.3333` | `2.3280` | `0.23%` | `33.33` | `33.34` | `0.03%` | `5%` |
| `0.85` | `5.6667` | `5.7848` | `2.09%` | `66.67` | `67.91` | `1.86%` | `10%` |

### Incident Commander 25-Seed Balance Proof (`src/scenarios/__tests__/scenarios.test.ts`)

Unscripted runs across 25 distinct PRNG seeds (`judge-seed-1`..`judge-seed-25`):

| Scenario | Good Avg | Bad Avg | Good Win Rate | Sample Recovery |
| :--- | :---: | :---: | :---: | :---: |
| `midnight-flash-sale` | `77.7` | `70.7` | `22 / 25` | `23.5s` (`B`) |
| `botnet-flood` | `96.3` | `70.4` | `25 / 25` | `6.0s` (`A`) |
| `flaky-payment-api` | `47.2` | `33.9` | `25 / 25` | `47.5s` (`C`) |
| `messaging-storm` | `52.1` | `46.7` | `25 / 25` | `35.5s` (`B`) |
| `university-enrollment` | `92.9` | `46.9` | `25 / 25` | `18.5s` (`A`) |
| `credential-stuffing` | `95.0` | `58.6` | `25 / 25` | `6.0s` (`A`) |

*On `midnight-flash-sale`, aggressive `4x` blind retries beat the safer run on 3 rare seeds in raw completion count while still losing on p95 SLO and Grade `F` hardening — reported honestly rather than scripted.*

### Additional Test Coverage

- **Little's Law (`littles-law.test.ts`):** `L = λ * W` on M/M/1, M/M/4, and multi-hop pipelines.
- **Exact conservation (`conservation.test.ts`):** `arrivals === succeeded + failed + dropped + inFlight` at every `0.5s` sample under simultaneous chaos.
- **Determinism (`determinism.test.ts`):** identical seed + config + fault schedule produces identical metrics and event logs.
- **Defences & mechanics:** retry amplification, token bucket, circuit breaker, singleflight cache stampede, auto-scaler hysteresis, strict config validation, custom topology tuning, credential-stuffing WAF scaling, and `fixNode` cleanup.
- **Replay parser (`parser.test.ts`):** HAR 1.2, `page` host precedence, `mimeType` detection, BOM stripping, JSON arrays/wrappers/single logs, NDJSON, CSV, CLF, plain logs, UTC normalization, `4xx`/`5xx`/`3xx` separation, `50,000`-entry truncation, and non-log rejection.
- **UI invariants (`placement.test.ts`, `stress.test.ts`):** node and attacker placement validation, stress-tier mapping, and `isNodeUp()` health gating.

---

## Architecture and Limits

<p align="center">
  <img src="docs/assets/architecture.png" alt="NetCollapse module architecture diagram: src/sim, src/scenarios, src/replay, and src/ui" width="100%" />
</p>

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full technical map.

- **Pure simulation core:** `src/sim/` has zero React, DOM, `Date.now()`, or `Math.random()`.
- **UI timers note:** `setTimeout`/`setInterval` calls in `src/ui/` are strictly for visual/input polish (button pulses, copy toast, tap expressions, mascot roaming/typing, RPG wind-up). Zero simulation physics run on timers.
- **Audio (SFX) mapping (`src/ui/sfx.ts`, on by default at low gain `0.13` after first click; click `SFX` to mute):**

| Function | Real Trigger |
| :--- | :--- |
| `playHoverSfx(kind)` / `playMascotTapSfx(kind)` | Hovering or clicking any of the 10 hardware node sprites (including WAF's double-tap shield parry & deflect slam) |
| `playTierWarningSfx(tier)` | Live system stress tier change (`nominal` / `elevated` / `critical` / `broken`) |
| `playSimEventSfx(type)` | Engine event: `breaker-trip`, `cache-expire`, `chaos` injection, or `scale-up` boot |
| `playStealerAlertSfx()` / `Hover` / `Tap` | Password Stealer wave injected, hovered, or tapped |
| `playUiAckSfx()` / `playInvalidPlacementSfx()` | Defence/mode/config update, or rejected drag placement in Custom Architect |
| `playPixelSpeechBlip` / `playJudge*` / `playRpg*` / `playPortalJumpSfx` / `playMeme*` | Auditor mascot speech blips, hover/tap, portal hop, and BOOM launcher cues |

- **Assets & licence:** all 16-bit sprites, icons, charts, banners, the standalone vector logo ([`docs/assets/logo.svg`](docs/assets/logo.svg)), and Web Audio cues in this repository are original code written for NetCollapse (plus local screenshots captured from our own build). No external asset packs, stock media, CDNs, or third-party fonts are used.
- **Console polish:** animated HD fractured-`N` SVG logo (staggered intro on load and when returning to Sandbox home, plus a subtle peek-and-pry hover surprise), flat obsidian-graphite UI, zero-radius hairline framing, WCAG-checked contrast (`--dim` `>= 5.6:1`), themed scrollbars, inline colored vector icons, machined reticle custom cursor (fine pointers only, hides over text inputs/touch/blur), inline offline SVG favicon, `Space` / `.` / `R` shortcuts, `prefers-reduced-motion` + manual `FX` toggle, and clean layout at `1024px+`.
- **What this does NOT model:** single-region only (no cross-AZ partitions, TCP slow-start, GC pauses, or Raft/Paxos). Auth TLS models plaintext confidentiality visually while `src/sim/` fails closed (`503`) if an edge node crashes. Browser replay cannot capture live external sites due to browser sandboxing.

---

## How AI Tools Were Used

Built with AI coding assistance (Antigravity / Gemini) for TypeScript DES engine implementation, Vitest suites, SVG pixel-sprite authoring, procedural Web Audio synthesis, browser QA checks, and README/visual asset generation. All design direction, physics rules, mascot ideas, SFX tuning, honesty constraints, and final verification were directed and reviewed locally. 
