# AGENTS.md — NetCollapse Project Rules

Code Olympics Winter Championship 2026 · **Freestyle** lane.

## Project Identity
**NetCollapse** is an offline-first, client-side discrete-event simulator of distributed web architectures under stress and failure. Infrastructure nodes visibly react to real simulation state — zero decorative timers, zero scripted outcomes.

## Hard Architectural Rules
1. **Stack:** React 18, Vite, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), Vitest. No additional runtime dependencies beyond `react` and `react-dom` without explicit approval.
2. **Offline First:** Zero network calls, zero CDNs, zero external fonts. Everything runs locally from a clean checkout.
3. **Pure Simulation Core:** `src/sim/` must remain 100% pure TypeScript — no React, no DOM (`window`/`document`), no `Date.now()`, no `Math.random()`. Use the seeded `mulberry32` PRNG and deterministic min-heap event queue.
4. **Honesty Rule:** Every visual effect (sweat, shake, ring color, breaker gate, sparks, speech bubbles) must be computed directly from live simulation state.
5. **Strict Verification:** Never loosen a test tolerance to make a test pass. Fix the engine or report the failure honestly. Always print and report real measured numbers.
6. **Code Hygiene:** Zero `any`, small focused modules, clear names, comments explain *why* not *what*, no dead code.
7. **Git Policy:** Commit locally after each verified gate with clear messages. **Never push to any remote unless explicitly asked.**
8. **Secrets:** Never commit keys, tokens, or personal data.

## Key Invariants
- User-request conservation holds at every metric sample: `arrivals === succeeded + failed + dropped + inFlight`.
- Same seed + config + fault schedule produces identical metric samples and event logs.
- All boundary inputs (config, seed, scenario JSON, HAR/log files) validate cleanly and throw typed errors on invalid data.
