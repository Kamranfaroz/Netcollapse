# NetCollapse

**Watch a distributed web app bend, sweat, crash, and recover — powered by a real discrete-event queueing engine running 100% offline in your browser.**

**Code Olympics Winter Championship 2026 · Lane: Freestyle**

---

## Why I Built This

Most system-design diagrams are static boxes with arrows. Most outage demos are either random animations or dry spreadsheets that never let you *feel* what happens when a database stalls or a botnet hits at midnight.

**NetCollapse** turns a real web stack into a cast of tiny 16-bit pixel characters wired directly to a deterministic queueing simulator (`src/sim/`). Every sweat drop, warning color, tremor, circuit-breaker gate, speech bubble, and chiptune sound effect comes straight from live simulation math — no fake timers, no scripted quiz outcomes, no backend, no CDNs, and no external fonts.

---

## Quick Start

Requires **Node.js >= 20** (tested on Node 24; see `.nvmrc`).

```bash
npm install
npm run dev      # Start locally (fully offline)
```

Verify everything with one check:

```bash
npm run typecheck
npm test         # 15 test files, 61 tests
npm run build    # Outputs static dist/ (base: './')
```

---

## Five Modes (via the top-left Modes menu)

1. **Sandbox Lab**
   Pick from 5 ready-made web architectures and break them however you like:
   - `E-Commerce Checkout` (8 nodes — DNS, WAF, LB, 2 APIs, Cache, DB, Payment)
   - `Messaging App` (9 nodes — adds TLS Crypto & Msg Broker)
   - `University Portal` (8 nodes — Auth TLS & Reg Server)
   - `Payment Gateway` (4 nodes — direct 3rd-party dependency)
   - `Read-Heavy Catalog` (4 nodes — cache-first single API)

   Inject live faults (**DDoS Bot Flood**, **Password Stealer**, **Retry Storm**, **DB/Payment Latency Spike**, **Crash API Node**, **Expire Hot Cache**), toggle real defences (**Rate Limiter**, **WAF**, **DB/Payment Circuit Breakers**, **Auto-Scaler**, **Singleflight Cache Coalescing**, **Client Retry Policy**), click any node to inspect live numbers (`workers`, `queue`, `p95`, `error rate`, `503 drops`) or tune/slow/boost/fix/crash it on the spot.

2. **Custom Architect**
   Build your own stack (`+`/`−` DNS, WAF, TLS, LB, up to 6 APIs, Cache, Server, DB, Payment), drag nodes around the stage, and target the **Password Stealer** at any specific tier with a live `WAF · TLS · RL` defence readout.
   - Dragging a node into an invalid tier (like putting the Database in front of the APIs, or dropping an attacker inside the private backend) rattles it red, glides it back to a safe spot, and pops up a plain-English reason explaining where it belongs.
   - Leaving or resetting with unsaved edits asks for confirmation so you never lose your layout by mistake.

3. **Guided Tour (`Learn`)**
   Switch between any of the 5 scenarios and follow the Auditor mascot across each part of that app. It explains in simple words what each piece does (`DNS`, `WAF`, `Auth TLS`, `LB`, `API`, `Cache`, `Server`, `DB`, `External`), why **Source** is innocent users while attackers arrive separately, how **Password Stealer** threatens privacy when Auth TLS is missing, and lets you try safe live demos (`Send Bot Burst`, `Password Stealer`, `Scale to 4 Pods`, `Expire Cache`, `Slow DB/API`).

4. **Incident Commander**
   Handle **6 realistic outage scenarios**. Each run pauses automatically when a real metric trigger fires, asks you to pick an **Immediate Fix** and a **Permanent Fix**, plays out your choices live, and grades you with a **3-Timeline Comparison** (*Do-Nothing* vs. *Your Run* vs. *Day-0 Hardened*) plus deterministic **Markdown** and **JSON** post-mortem exports.
   - Exit-confirmation dialogs protect active quizzes from accidental `Reset`, scenario switches, mode changes, logo clicks, or tab closes.

5. **Traffic Replay (Read-Only)**
   Drop an exported trace (up to `10 MB` / `50,000` entries) or try the **3 bundled examples** (`checkout-outage.har`, `flash-sale-access-log.json`, `messaging-cdn-trace.har`):
   - Supports **HAR 1.2**, **JSON arrays/wrappers/single structured app logs** (mapping `level: "error"` / `"warn"` cleanly), **NDJSON/JSONL**, **CSV**, **Nginx/Apache access logs**, and **timestamped plain-text logs** (with UTF-8 BOM stripping and UTC normalization).
   - **No fake results:** unrelated business JSON (like product orders, project lists, or schema catalogs) is rejected with a clear `UNSUPPORTED_FORMAT` error instead of showing bogus `200 OK` requests.
   - Automatically builds the website's matching topology from the trace (preferring HAR `page` host over CDN frequency, catching extensionless CSS/JS via `mimeType`, flagging unencrypted `http://`, and separating `2xx`, `3xx`, `4xx`, `429`, `5xx`, and timeouts).
   - Includes a timeline scrubber, `1× / 2× / 4× / 8×` playback, read-only node inspection (no dragging or editing), and accurate replay-only characters (`CDN Edge` and `Redirect`).

---

## Meet the Cast & Mascot Features

### Infrastructure & Threat Characters (16-bit Pixel Art)
Each part has its own color palette, idle/hover/tap animations, and punchy procedural Web Audio sound effect:
- **10 Hardware Nodes:** `Source` (innocent users & client retries), `DNS`, `WAF`, `Auth TLS / Encryption` (lock), `Load Balancer`, `API` (with exact live worker-load side bar), `Cache`, `Database`, `Server / Broker`, and `External (3rd Party)`.
- **Honest stress states:** nodes shift smoothly from nominal → amber `WARN` (sweat drops + tremor) → blazing red `CRIT` → `CRASH 503`. When `WAF`, `Auth TLS`, or `Cache` crashes, their protection visuals immediately drop too — no pretending a dead lock or firewall still shields you.
- **Password Stealer (villain):** hooded dark-plum attacker with a skeleton key.
  - **No Auth TLS & no WAF:** crimson beam — reads plaintext passwords (`READING · <TARGET>`).
  - **Auth TLS up, WAF off:** cyan beam with moving locked packets hitting the padlock — encryption blocks *reading*, **not** the flood (`NO READ · SPRAYING`, `"Can't read, still flooding!"`).
  - **WAF active:** violet beam halted at the firewall (`BLOCKED BY WAF`, rattled eyes).
  - Draggable in live modes, with edge-only placement validation.
- **Evil Botnet (DDoS drone):** crimson-horned evil twin of innocent `Source`, spawning separately during DDoS floods or `429` bursts — never blamed on innocent `Source`.
- **Replay-Only Characters:** `CDN Edge` (static assets & `304`/cache hits) and `Redirect` (`3xx` chains), shown strictly when the trace actually contains them.

### The Global Auditor Mascot (+ Intern Sidekick)
A 3D-layered pixel supervisor who roams across every mode without getting in your way:
- **Cursor-tracking 3D tilt** with 8 distinct entrance/exit animations (`warp`, `drop`, `peek`, `glitch`, `portal-spin`, `hatch-pop`, `zip-corner`, `phase-cloak`).
- **Portal hopping & auto-dodge:** teleports cleanly instead of sliding across nodes, and hops away from inspectors, quiz modals, docks, and replay logs. Fully draggable, with a soft grounded shadow.
- **Controls on tap:** click him to reveal `❚❚ Pause / ▶ Play`, `BOOM`, and `↻` (reset corner). Pausing locks his position right where you put him.
- **BOOM RPG launcher:** fires an oversized pixel rocket that shakes the stage and crashes a live node in Sandbox/Custom. In Incident/Replay he does a wagging "no" finger meme. In Guided Tour he refuses for a random `2–5` tries before giving in (`"Fine! You asked for it!"`) and returning to the lesson.
- **Live situational reactions:** reacts to node warnings/crashes, Password Stealer attacks (noting missing/crashed Auth TLS vs. active TLS vs. WAF blocks), Evil Botnet floods, and WAF toggles — with pixel-voice blips (`BUB`/`FX`/`SFX` toggles in the top right).
- **Intern meme skits:** periodically, a green Intern bot sneaks in trying to leak hints or complain about Friday deploys, only for the Auditor to loom up behind him, cover his mouth, and drag him off-screen. (And yes, you can hover/drag/tap the skit too.)

### Console Polish
- **Flat obsidian-graphite UI** with zero-radius hairline framing, themed scrollbars, animated mode & preset dropdowns, and custom inline colored SVG icons.
- **Machined reticle custom cursor** (fine pointers only, frame-rate independent, snaps on re-entry, hides over text inputs/touch/blur).
- **Keyboard shortcuts:** `Space` Play/Pause · `.` Step `+0.5s` · `R` Reset (asks before resetting dirty Custom mode).
- **Accessibility & responsiveness:** respects `prefers-reduced-motion` + manual `FX` toggle, hides stray text carets on non-editable controls, inline offline SVG favicon, and fits cleanly at `1024px+`.

---

## Proof It's Real (Measured Test Results)

Run `npm test` to reproduce every number below locally (**15 test files, 61 tests passed**).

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

*(On `midnight-flash-sale`, aggressive `4×` blind retries beat the safer run on 3 rare seeds in raw completion count while still losing on p95 SLO and Grade `F` hardening — reported honestly rather than scripted.)*

### Other Automated Checks
- **Little's Law (`littles-law.test.ts`):** `L = λ · W` on M/M/1, M/M/4, and full multi-hop pipelines.
- **Exact request conservation (`conservation.test.ts`):** `arrivals === succeeded + failed + dropped + inFlight` at every `0.5s` sample under simultaneous chaos.
- **Determinism (`determinism.test.ts`):** same seed + config + fault schedule = identical metrics and event logs.
- **Retry amplification, token bucket, circuit breaker, cache stampede, auto-scaler hysteresis, strict config validation, custom topology tuning, credential-stuffing WAF scaling + `fixNode` cleanup.**
- **Replay parser (`parser.test.ts`):** HAR 1.2, `page` host precedence, extensionless CSS/JS via `mimeType`, BOM stripping, JSON arrays/wrappers/single structured logs, NDJSON, CSV, CLF, plain app logs, UTC normalization, `4xx`/`5xx`/`3xx` separation, `50,000`-entry truncation, and non-log rejection.
- **UI logic (`placement.test.ts`, `stress.test.ts`):** node and attacker placement validation, stress-tier mapping, and `isNodeUp()` health gating.

---

## Architecture & Honest Limits

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the high-level diagram.

- **Pure simulation core:** `src/sim/` has zero React, DOM, `Date.now()`, or `Math.random()`.
- **Minimal dependencies:** only `react` and `react-dom` (`18.3.1`) at runtime. All sprites, charts, cursor, and Web Audio SFX are hand-written.
- **Smooth 60fps packets:** pre-allocated SVG `<rect>` pool mutated directly in `requestAnimationFrame` (capped at `60` packets/frame in Replay).
- **What this does NOT model:** single-region only (no cross-AZ partitions, TCP slow-start, GC pauses, or Raft/Paxos). Auth TLS models plaintext confidentiality visually while `src/sim/` fails closed (`503`) if an edge node crashes. Browser replay cannot capture live external sites due to browser sandboxing.

---

## How AI Tools Were Used

Built with AI coding assistance (Antigravity / Gemini) for TypeScript DES engine implementation, Vitest suites, SVG pixel-sprite authoring, procedural Web Audio synthesis, browser QA checks, and README/UI refinement. All design direction, physics rules, mascot ideas, SFX tuning, honesty constraints, and final verification were directed and reviewed locally.
