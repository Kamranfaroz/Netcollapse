import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyTimedEvent,
  applyChoiceEffects,
  buildPostMortem,
  buildScenarioConfig,
  checkTriggerFired,
  evaluateIncident,
  formatPostMortemJson,
  formatPostMortemMarkdown,
  SCENARIOS,
  summarizeRun,
  type IncidentEvaluation,
  type ScenarioChoice,
  type ScenarioDefinition,
} from '../../scenarios';
import {
  SimulationEngine,
  type MetricSample,
  type SimEventLogEntry,
  type VisualPacketEvent,
} from '../../sim';
import { playSimEventSfx, playTierWarningSfx, playUiAckSfx, unlockSfx } from '../sfx';
import { computeSystemTier, type StressTier } from '../stress';
import { StageCanvas } from './StageCanvas';
import { TelemetryDock } from './TelemetryDock';

type IncidentPhase = 'briefing' | 'running' | 'decision' | 'resolving' | 'complete';

function ComparisonChart({
  title,
  baseline,
  actual,
  hardened,
  unit,
  scale = 1,
}: {
  title: string;
  baseline: readonly number[];
  actual: readonly number[];
  hardened: readonly number[];
  unit: string;
  scale?: number;
}) {
  const w = 360;
  const h = 110;
  const pad = 6;
  const maxVal = Math.max(
    1,
    ...baseline.map((v) => v * scale),
    ...actual.map((v) => v * scale),
    ...hardened.map((v) => v * scale),
  );

  const toPath = (data: readonly number[]) => {
    if (data.length === 0) return '';
    const stepX = data.length === 1 ? 0 : (w - pad * 2) / (data.length - 1);
    return (
      'M' +
      data
        .map((v, i) => {
          const x = pad + i * stepX;
          const y = h - pad - (Math.max(0, v * scale) / maxVal) * (h - pad * 2);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' L')
    );
  };

  return (
    <div style={{ background: 'var(--bg)', border: '1px solid var(--line-2)', padding: 10 }}>
      <div className="panel-row" style={{ marginBottom: 6 }}>
        <span style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--dim)' }}>{title}</span>
        <span className="tabular" style={{ fontSize: 10, color: 'var(--tx-2)' }}>
          max {maxVal.toFixed(maxVal >= 20 ? 0 : 1)}
          {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 108, display: 'block' }}>
        <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke="#141a33" strokeDasharray="3 4" />
        <path d={toPath(baseline)} fill="none" stroke="#ff2e4c" strokeWidth={1.6} strokeDasharray="5 4" />
        <path d={toPath(hardened)} fill="none" stroke="#6ee7a8" strokeWidth={1.8} />
        <path d={toPath(actual)} fill="none" stroke="#22d3ee" strokeWidth={2} />
      </svg>
      <div style={{ display: 'flex', gap: 12, fontFamily: 'var(--mono)', fontSize: 9.5, marginTop: 4 }}>
        <span style={{ color: '#ff2e4c' }}>--- Do-Nothing</span>
        <span style={{ color: '#22d3ee' }}>— Your Run</span>
        <span style={{ color: '#6ee7a8' }}>— Day-0 Hardened</span>
      </div>
    </div>
  );
}

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface IncidentViewProps {
  showBubbles: boolean;
  reducedMotion: boolean;
  seed: string;
}

export function IncidentView({ showBubbles, reducedMotion, seed }: IncidentViewProps) {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const scenario: ScenarioDefinition = SCENARIOS[scenarioIdx]!;
  const [phase, setPhase] = useState<IncidentPhase>('briefing');
  const [speed, setSpeed] = useState<number>(2);
  const [selectedImm, setSelectedImm] = useState<ScenarioChoice>(scenario.immediateChoices[0]!);
  const [selectedPerm, setSelectedPerm] = useState<ScenarioChoice>(scenario.permanentChoices[0]!);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<IncidentEvaluation | null>(null);
  const [copyStatus, setCopyStatus] = useState<string>('');

  const engineRef = useRef<SimulationEngine>(new SimulationEngine(buildScenarioConfig(scenario, seed)));
  const pendingPacketsRef = useRef<VisualPacketEvent[]>([]);
  const firedEventsRef = useRef<Set<number>>(new Set());
  const triggerTimeRef = useRef<number | null>(null);
  const lastTierRef = useRef<StressTier>('nominal');

  const [sample, setSample] = useState<MetricSample>(() => engineRef.current.getLatestSample());
  const [history, setHistory] = useState<readonly MetricSample[]>(() => engineRef.current.getHistory());
  const [events, setEvents] = useState<readonly SimEventLogEntry[]>(() => engineRef.current.getEventLog());

  const resetIncident = useCallback(
    (nextScenario: ScenarioDefinition, nextSeed: string = seed) => {
      const eng = new SimulationEngine(buildScenarioConfig(nextScenario, nextSeed));
      engineRef.current = eng;
      pendingPacketsRef.current = [];
      firedEventsRef.current = new Set();
      triggerTimeRef.current = null;
      lastTierRef.current = 'nominal';
      setSelectedImm(nextScenario.immediateChoices[0]!);
      setSelectedPerm(nextScenario.permanentChoices[0]!);
      setSelectedNodeId(null);
      setEvaluation(null);
      setCopyStatus('');
      setPhase('briefing');
      setSample(eng.getLatestSample());
      setHistory([...eng.getHistory()]);
      setEvents([...eng.getEventLog()]);
    },
    [seed],
  );

  const handleSelectScenario = (idx: number) => {
    setScenarioIdx(idx);
    resetIncident(SCENARIOS[idx]!);
    playUiAckSfx();
  };

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;
  const immRef = useRef(selectedImm);
  immRef.current = selectedImm;
  const permRef = useRef(selectedPerm);
  permRef.current = selectedPerm;
  const seedRef = useRef(seed);
  seedRef.current = seed;

  const finalizeRun = useCallback(() => {
    const sc = scenarioRef.current;
    const eng = engineRef.current;
    const summary = summarizeRun(eng.getHistory(), eng.getEventLog(), sc.baselineP95Ms, triggerTimeRef.current);
    const ev = evaluateIncident(sc, seedRef.current, immRef.current, permRef.current, {
      summary,
      triggerTimeS: triggerTimeRef.current,
    });
    setEvaluation(ev);
    setPhase('complete');
    playTierWarningSfx(ev.compositeScore >= 70 ? 'nominal' : ev.compositeScore >= 45 ? 'elevated' : 'critical');
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudTimer = 0;

    const tick = (ts: number) => {
      const rawDt = Math.max(0, (ts - lastTs) / 1000);
      lastTs = ts;
      const clampedDt = Math.min(0.1, rawDt);
      const curPhase = phaseRef.current;

      if (curPhase === 'running' || curPhase === 'resolving') {
        const eng = engineRef.current;
        const sc = scenarioRef.current;
        const nextTarget = Math.min(sc.durationS, eng.getTimeS() + clampedDt * speedRef.current);

        // Fire any scheduled scenario faults right at their exact timestamp
        for (let i = 0; i < sc.timedEvents.length; i += 1) {
          const ev = sc.timedEvents[i]!;
          if (!firedEventsRef.current.has(i) && ev.timeS <= nextTarget) {
            firedEventsRef.current.add(i);
            eng.runUntil(ev.timeS);
            applyTimedEvent(eng, ev);
            playSimEventSfx(ev.kind === 'cacheExpire' ? 'cache-expire' : 'chaos');
          }
        }

        eng.runUntil(nextTarget);
        const drained = eng.drainVisualPackets();
        if (drained.length > 0) pendingPacketsRef.current.push(...drained);

        const latest = eng.getLatestSample();
        if (curPhase === 'running' && checkTriggerFired(sc, latest)) {
          triggerTimeRef.current = eng.getTimeS();
          setSample(latest);
          setHistory([...eng.getHistory()]);
          setEvents([...eng.getEventLog()]);
          setPhase('decision');
          playTierWarningSfx('critical');
          rafId = window.requestAnimationFrame(tick);
          return;
        }

        if (eng.getTimeS() >= sc.durationS) {
          setSample(latest);
          setHistory([...eng.getHistory()]);
          setEvents([...eng.getEventLog()]);
          finalizeRun();
          rafId = window.requestAnimationFrame(tick);
          return;
        }

        hudTimer += clampedDt;
        if (hudTimer >= 0.066) {
          hudTimer = 0;
          const tier = computeSystemTier(latest.nodes, sc.baselineP95Ms);
          if (tier !== lastTierRef.current) {
            lastTierRef.current = tier;
            playTierWarningSfx(tier);
          }
          setSample(latest);
          setHistory([...eng.getHistory()]);
          setEvents([...eng.getEventLog()]);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [finalizeRun]);

  const handleApplyChoices = () => {
    const eng = engineRef.current;
    applyChoiceEffects(eng, selectedImm.effects);
    applyChoiceEffects(eng, selectedPerm.effects);
    playUiAckSfx();
    setPhase('resolving');
  };

  const handleDownloadMd = () => {
    if (!evaluation) return;
    const report = buildPostMortem(evaluation);
    downloadFile(
      `${evaluation.scenarioId}-${evaluation.seed}.md`,
      formatPostMortemMarkdown(report),
      'text/markdown;charset=utf-8',
    );
  };

  const handleDownloadJson = () => {
    if (!evaluation) return;
    const report = buildPostMortem(evaluation);
    downloadFile(
      `${evaluation.scenarioId}-${evaluation.seed}.json`,
      formatPostMortemJson(report),
      'application/json;charset=utf-8',
    );
  };

  const handleCopyMd = async () => {
    if (!evaluation) return;
    const md = formatPostMortemMarkdown(buildPostMortem(evaluation));
    try {
      await navigator.clipboard.writeText(md);
      setCopyStatus('COPIED');
      window.setTimeout(() => setCopyStatus(''), 1500);
    } catch {
      setCopyStatus('SELECT/DOWNLOAD');
    }
  };

  const def = engineRef.current.getDefences();
  const isPlaying = phase === 'running' || phase === 'resolving';

  return (
    <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr) 172px', minHeight: 0 }}>
      {/* Incident Scenario Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '8px 14px',
          background: 'var(--bg-2)',
          borderBottom: '1px solid var(--line-2)',
          fontFamily: 'var(--mono)',
          fontSize: 11,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span className="brand-idx">IC</span>
          {SCENARIOS.map((sc, idx) => (
            <button
              key={sc.id}
              type="button"
              className={`sys-btn ${scenarioIdx === idx ? 'active' : ''}`}
              onClick={() => handleSelectScenario(idx)}
            >
              {idx + 1}. {sc.title}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="tabular" style={{ color: 'var(--tx-2)' }}>
            T+{sample.timeS.toFixed(1)}s / {scenario.durationS}s
          </span>
          {[1, 2, 4].map((sp) => (
            <button
              key={sp}
              type="button"
              className={`sys-btn ${speed === sp ? 'active' : ''}`}
              style={{ padding: '0 6px' }}
              onClick={() => setSpeed(sp)}
            >
              {sp}×
            </button>
          ))}
          <button
            type="button"
            className="sys-btn"
            onClick={() => resetIncident(scenario)}
          >
            RESET
          </button>
          <span className="conservation-pill tabular">
            <span className="status-dot" />
            {sample.conservationDelta === 0 ? 'Δ=0 OK' : `Δ=${sample.conservationDelta}`}
          </span>
        </div>
      </div>

      {/* Main Live Stage + Anchored Overlays */}
      <div style={{ position: 'relative', minHeight: 0, overflow: 'hidden', display: 'flex' }}>
        <StageCanvas
          presetId={scenario.preset}
          sample={sample}
          baselineP95Ms={scenario.baselineP95Ms}
          showBubbles={showBubbles}
          reducedMotion={reducedMotion}
          selectedNodeId={selectedNodeId}
          onSelectNode={setSelectedNodeId}
          onSlowNode={() => {}}
          onCrashNode={() => {}}
          allowControls={false}
          rateLimiterEnabled={Boolean(def.rateLimiter?.enabled)}
          cacheCoalescing={Boolean(def.cacheCoalescing)}
          pendingPacketsRef={pendingPacketsRef}
          isPlaying={isPlaying}
        />

        {/* Briefing Overlay */}
        {phase === 'briefing' && (
          <div className="incident-overlay">
            <div className="incident-card">
              <div className="sec-bar">
                <span className="idx">BRIEF</span>
                <span>{scenario.title}</span>
                <span className="rule" />
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--tx-2)', lineHeight: 1.55 }}>
                {scenario.briefing}
              </p>
              <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--dim)' }}>
                SEED: <span style={{ color: 'var(--tx)' }}>{seed}</span> · PRESET: {scenario.preset} · TRIGGER: {scenario.trigger.kind} ≥ {scenario.trigger.value}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="sys-btn active"
                  style={{ height: 34, padding: '0 16px' }}
                  onClick={() => {
                    unlockSfx();
                    playUiAckSfx();
                    setPhase('running');
                  }}
                >
                  [ START INCIDENT ]
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Decision Trigger Overlay */}
        {phase === 'decision' && (
          <div className="incident-overlay">
            <div className="incident-card" style={{ borderLeftColor: 'var(--crit)', maxWidth: 680 }}>
              <div className="sec-bar">
                <span className="idx" style={{ borderColor: 'var(--crit)', color: '#ffd4dc' }}>
                  ALERT
                </span>
                <span style={{ color: '#ff8ca0' }}>
                  TRIGGERED AT T+{sample.timeS.toFixed(1)}s — CHOOSE RESPONSE
                </span>
                <span className="rule" />
              </div>

              <div className="decision-grid">
                <div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ac-2)', marginBottom: 6 }}>
                    1. IMMEDIATE FIX (STOP THE BLEEDING)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {scenario.immediateChoices.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`choice-btn ${selectedImm.id === c.id ? 'selected' : ''}`}
                        onClick={() => setSelectedImm(c)}
                      >
                        <strong>{c.label}</strong>
                        <span>{c.summary}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ok)', marginBottom: 6 }}>
                    2. PERMANENT FIX (HARDEN ARCHITECTURE)
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {scenario.permanentChoices.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`choice-btn ${selectedPerm.id === c.id ? 'selected' : ''}`}
                        onClick={() => setSelectedPerm(c)}
                      >
                        <strong>{c.label}</strong>
                        <span>{c.summary}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--dim)' }}>
                  No scripted outcomes — the engine plays out your exact choices live.
                </span>
                <button
                  type="button"
                  className="sys-btn active"
                  style={{ height: 34, padding: '0 16px' }}
                  onClick={handleApplyChoices}
                >
                  [ APPLY &amp; RESUME ]
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Counterfactual Debrief & Post-Mortem */}
        {phase === 'complete' && evaluation && (
          <div className="incident-overlay">
            <div className="incident-card" style={{ maxWidth: 820, maxHeight: '92%', overflowY: 'auto' }}>
              <div className="sec-bar">
                <span className="idx">DEBRIEF</span>
                <span>{evaluation.scenarioTitle} · SEED {evaluation.seed}</span>
                <span className="rule" />
                <span style={{ color: 'var(--ok)', fontWeight: 700 }}>
                  SCORE {evaluation.compositeScore}/100 · GRADE {evaluation.hardeningGrade}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                <div className="kpi-tile">
                  <span>AVAILABILITY</span>
                  <strong>{(evaluation.actual.availability * 100).toFixed(1)}%</strong>
                </div>
                <div className="kpi-tile">
                  <span>TIME TO RECOVER</span>
                  <strong>
                    {evaluation.actual.timeToRecoverS !== null
                      ? `${evaluation.actual.timeToRecoverS.toFixed(1)}s`
                      : 'NEVER'}
                  </strong>
                </div>
                <div className="kpi-tile">
                  <span>REVENUE SAVED</span>
                  <strong style={{ color: evaluation.revenueSaved >= 0 ? 'var(--ok)' : 'var(--crit)' }}>
                    ${evaluation.revenueSaved.toFixed(0)}
                  </strong>
                </div>
                <div className="kpi-tile">
                  <span>HARDENING</span>
                  <strong>
                    {evaluation.hardeningGrade} ({evaluation.errorReductionPct.toFixed(0)}% ↓ err)
                  </strong>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <ComparisonChart
                  title="ERROR RATE (%)"
                  baseline={evaluation.baseline.history.map((s) => s.errorRate)}
                  actual={evaluation.actual.history.map((s) => s.errorRate)}
                  hardened={evaluation.hardened.history.map((s) => s.errorRate)}
                  unit="%"
                  scale={100}
                />
                <ComparisonChart
                  title="P95 LATENCY (MS)"
                  baseline={evaluation.baseline.history.map((s) => s.p95Ms)}
                  actual={evaluation.actual.history.map((s) => s.p95Ms)}
                  hardened={evaluation.hardened.history.map((s) => s.p95Ms)}
                  unit="ms"
                />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="sys-btn" onClick={handleDownloadMd}>
                    [ EXPORT .MD ]
                  </button>
                  <button type="button" className="sys-btn" onClick={handleDownloadJson}>
                    [ EXPORT .JSON ]
                  </button>
                  <button type="button" className="sys-btn" onClick={() => void handleCopyMd()}>
                    {copyStatus ? `[ ${copyStatus} ]` : '[ COPY MD ]'}
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="sys-btn" onClick={() => resetIncident(scenario)}>
                    [ RETRY ]
                  </button>
                  <button
                    type="button"
                    className="sys-btn active"
                    onClick={() => handleSelectScenario((scenarioIdx + 1) % SCENARIOS.length)}
                  >
                    [ NEXT SCENARIO ]
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <TelemetryDock history={history} latest={sample} events={events} />
    </div>
  );
}
