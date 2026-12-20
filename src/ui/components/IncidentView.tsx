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
import { computeSystemTier, isNodeUp, type StressTier } from '../stress';
import { ConfirmDialog } from './ConfirmDialog';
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
    <div className="compare-chart">
      <div className="panel-row">
        <span style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--dim)' }}>{title}</span>
        <span className="tabular" style={{ fontSize: 10, color: 'var(--tx-2)' }}>
          max {maxVal.toFixed(maxVal >= 20 ? 0 : 1)}
          {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 108, display: 'block' }}>
        <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke="var(--line)" strokeDasharray="3 4" />
        <path d={toPath(baseline)} fill="none" stroke="var(--crit)" strokeWidth={1.6} strokeDasharray="5 4" />
        <path d={toPath(hardened)} fill="none" stroke="var(--ok)" strokeWidth={1.8} />
        <path d={toPath(actual)} fill="none" stroke="var(--ac-2)" strokeWidth={2} />
      </svg>
      <div style={{ display: 'flex', gap: 12, fontFamily: 'var(--mono)', fontSize: 9.5, marginTop: 2 }}>
        <span style={{ color: 'var(--crit)' }}>--- Do-Nothing</span>
        <span style={{ color: 'var(--ac-2)' }}>— Your Run</span>
        <span style={{ color: 'var(--ok)' }}>— Day-0 Hardened</span>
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
  onQuizChoiceChange?: (choiceKey: string) => void;
  onQuizActiveChange?: (active: boolean) => void;
  onInProgressChange?: (inProgress: boolean) => void;
  onAttackStateChange?: (state: {
    credStuffing: boolean;
    ddos: boolean;
    wafEnabled: boolean;
    hasTls: boolean;
  }) => void;
}

export function IncidentView({
  showBubbles,
  reducedMotion,
  seed,
  onQuizChoiceChange,
  onQuizActiveChange,
  onInProgressChange,
  onAttackStateChange,
}: IncidentViewProps) {
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const scenario: ScenarioDefinition = SCENARIOS[scenarioIdx]!;
  const [phase, setPhase] = useState<IncidentPhase>('briefing');
  const [speed, setSpeed] = useState<number>(2);
  const [selectedImm, setSelectedImm] = useState<ScenarioChoice>(scenario.immediateChoices[0]!);
  const [selectedPerm, setSelectedPerm] = useState<ScenarioChoice>(scenario.permanentChoices[0]!);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<IncidentEvaluation | null>(null);
  const [copyStatus, setCopyStatus] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<
    { kind: 'scenario'; idx: number } | { kind: 'reset' } | null
  >(null);
  const [activeFaultEvents, setActiveFaultEvents] = useState<
    Array<{
      id: number;
      kind: ScenarioDefinition['timedEvents'][number]['kind'];
      timeS: number;
      endsAtS: number;
      nodeId: string;
      description: string;
      tag: string;
      severity: 'warn' | 'crit';
    }>
  >([]);

  const engineRef = useRef<SimulationEngine>(new SimulationEngine(buildScenarioConfig(scenario, seed)));
  const pendingPacketsRef = useRef<VisualPacketEvent[]>([]);
  const firedEventsRef = useRef<Set<number>>(new Set());
  const triggerTimeRef = useRef<number | null>(null);
  const lastTierRef = useRef<StressTier>('nominal');
  const choiceSeqRef = useRef(0);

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
      setActiveFaultEvents([]);
      setPhase('briefing');
      setSample(eng.getLatestSample());
      setHistory([...eng.getHistory()]);
      setEvents([...eng.getEventLog()]);
    },
    [seed],
  );

  const inProgress = phase === 'running' || phase === 'decision' || phase === 'resolving';

  const applySelectScenario = (idx: number) => {
    setScenarioIdx(idx);
    resetIncident(SCENARIOS[idx]!);
    playUiAckSfx();
  };

  const handleSelectScenario = (idx: number) => {
    if (idx === scenarioIdx) return;
    if (inProgress) {
      setPendingAction({ kind: 'scenario', idx });
      return;
    }
    applySelectScenario(idx);
  };

  const handleResetClick = () => {
    if (inProgress) {
      setPendingAction({ kind: 'reset' });
      return;
    }
    resetIncident(scenario);
  };

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    onQuizActiveChange?.(phase === 'decision');
  }, [phase, onQuizActiveChange]);

  useEffect(() => {
    onInProgressChange?.(inProgress);
  }, [inProgress, onInProgressChange]);

  useEffect(() => {
    return () => {
      onQuizActiveChange?.(false);
      onInProgressChange?.(false);
    };
  }, [onQuizActiveChange, onInProgressChange]);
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
            const nodeId =
              ev.nodeId ??
              (ev.kind === 'cacheExpire'
                ? 'cache'
                : ev.kind === 'ddos'
                  ? (eng.getLatestSample().nodes.find((n) => n.kind === 'waf')?.id ??
                    eng.getLatestSample().nodes.find((n) => n.kind === 'dns')?.id ??
                    eng.getLatestSample().nodes.find((n) => n.kind === 'lb')?.id ??
                    'api-1')
                  : ev.kind === 'credStuffing'
                    ? (eng.getLatestSample().nodes.find((n) => n.kind === 'encryption')?.id ??
                      eng.getLatestSample().nodes.find((n) => n.kind === 'waf')?.id ??
                      'api-1')
                    : 'db');
            const tag =
              ev.kind === 'ddos'
                ? `BOTS +${ev.ratePerS ?? 200}`
                : ev.kind === 'credStuffing'
                  ? `PWD STEAL`
                  : ev.kind === 'cacheExpire'
                    ? 'TTL EXP'
                    : ev.kind === 'latencySpike'
                      ? `SLOW ×${ev.factor ?? 6}`
                      : ev.kind === 'nodeCrash'
                        ? 'CRASH'
                        : `RETRY ×${ev.factor ?? 6}`;
            const severity: 'warn' | 'crit' =
              ev.kind === 'nodeCrash' ||
              ev.kind === 'retryStorm' ||
              ev.kind === 'ddos' ||
              ev.kind === 'credStuffing'
                ? 'crit'
                : 'warn';
            setActiveFaultEvents((prev) => [
              ...prev.slice(-3),
              {
                id: i,
                kind: ev.kind,
                timeS: ev.timeS,
                endsAtS: ev.timeS + (ev.durationS ?? 8),
                nodeId,
                description: ev.description,
                tag,
                severity,
              },
            ]);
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

  // Compute live part-wise incident callouts from fired events + stressed nodes.
  const incidentCallouts = new Map<string, { label: string; severity: 'warn' | 'crit' }>();
  const liveFaultEvents = activeFaultEvents.filter((ev) => sample.timeS <= ev.endsAtS + 2);
  const incidentCredStuffing =
    phase !== 'briefing' &&
    phase !== 'complete' &&
    liveFaultEvents.some((ev) => ev.kind === 'credStuffing');
  const incidentDdos =
    phase !== 'briefing' &&
    phase !== 'complete' &&
    liveFaultEvents.some((ev) => ev.kind === 'ddos');
  const incidentHasTls = isNodeUp(sample.nodes.find((n) => n.kind === 'encryption'));
  const incidentWafEnabled = Boolean(
    def.waf?.enabled && isNodeUp(sample.nodes.find((n) => n.kind === 'waf')),
  );

  useEffect(() => {
    onAttackStateChange?.({
      credStuffing: incidentCredStuffing,
      ddos: incidentDdos,
      wafEnabled: incidentWafEnabled,
      hasTls: incidentHasTls,
    });
  }, [incidentCredStuffing, incidentDdos, incidentWafEnabled, incidentHasTls, onAttackStateChange]);

  useEffect(() => {
    return () => {
      onAttackStateChange?.({
        credStuffing: false,
        ddos: false,
        wafEnabled: false,
        hasTls: false,
      });
    };
  }, [onAttackStateChange]);
  for (const ev of liveFaultEvents) {
    incidentCallouts.set(ev.nodeId, { label: ev.tag, severity: ev.severity });
  }
  for (const n of sample.nodes) {
    if (n.status === 'crashed') {
      incidentCallouts.set(n.id, { label: 'CRASH', severity: 'crit' });
    } else if (n.breakerState === 'OPEN') {
      incidentCallouts.set(n.id, { label: 'OPEN', severity: 'crit' });
    } else if (n.errorRate >= 0.08 && !incidentCallouts.has(n.id)) {
      incidentCallouts.set(n.id, {
        label: `ERR ${(n.errorRate * 100).toFixed(0)}%`,
        severity: 'crit',
      });
    } else if (n.queueFill >= 0.45 && !incidentCallouts.has(n.id)) {
      incidentCallouts.set(n.id, {
        label: `Q ${(n.queueFill * 100).toFixed(0)}%`,
        severity: n.queueFill >= 0.75 ? 'crit' : 'warn',
      });
    } else if (n.p95Ms >= scenario.baselineP95Ms * 2.5 && !incidentCallouts.has(n.id)) {
      incidentCallouts.set(n.id, {
        label: `${(n.p95Ms / 1000).toFixed(1)}s`,
        severity: 'warn',
      });
    }
  }

  // Keep Source strictly innocent (only client retries attach to Source); attribute attacks in status strip.
  const totalArr = Math.max(1, sample.arrivalsTotal);
  const malPct =
    sample.arrivalsTotal > 0
      ? Math.round((sample.maliciousArrivalsTotal / totalArr) * 100)
      : 0;
  const retryPct =
    sample.arrivalsTotal > 0
      ? Math.round((Math.max(0, sample.totalAttempts - sample.arrivalsTotal) / totalArr) * 100)
      : 0;
  if (!incidentCallouts.has('source') && retryPct >= 20) {
    incidentCallouts.set('source', {
      label: `RTY +${retryPct}%`,
      severity: retryPct >= 40 ? 'crit' : 'warn',
    });
  }

  const attackLabel =
    incidentDdos && incidentCredStuffing
      ? `BOT+STEAL ${malPct}%`
      : incidentCredStuffing
        ? `STEAL ${malPct}%`
        : incidentDdos
          ? `BOTS ${malPct}%`
          : '';
  const originHint =
    (malPct >= 15 && attackLabel ? `${attackLabel} · ` : '') +
    (retryPct >= 20 ? `RTY +${retryPct}% · ` : '');

  const triggerStatus =
    originHint +
    (scenario.trigger.kind === 'errorRate'
      ? `ERR ${(sample.errorRate * 100).toFixed(1)}% / ${(scenario.trigger.value * 100).toFixed(0)}%`
      : scenario.trigger.kind === 'p95Ms'
        ? `P95 ${sample.p95Ms.toFixed(0)}ms / ${scenario.trigger.value}ms`
        : `T+${sample.timeS.toFixed(1)}s / ${scenario.trigger.value}s`);

  const affectedParts = Array.from(incidentCallouts.entries()).map(([id, info]) => {
    const name = sample.nodes.find((n) => n.id === id)?.label ?? id.toUpperCase();
    return { id, name, ...info };
  });

  const latestEvent = liveFaultEvents.length > 0 ? liveFaultEvents[liveFaultEvents.length - 1] : undefined;

  return (
    <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateRows: 'auto auto minmax(0, 1fr) 172px', minHeight: 0 }}>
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
            onClick={handleResetClick}
          >
            RESET
          </button>
          {sample.conservationDelta !== 0 && (
            <span className="conservation-pill tabular bad">
              <span className="status-dot" />
              Δ={sample.conservationDelta}
            </span>
          )}
        </div>
      </div>

      {/* Clean single-line Incident Status Strip (outside the SVG stage — zero overlap) */}
      <div className="incident-strip" aria-live="polite">
        {phase === 'running' || phase === 'resolving' ? (
          <>
            <div className="incident-strip-left">
              <span className={`incident-strip-state ${latestEvent?.severity === 'crit' ? 'is-crit' : latestEvent ? 'is-warn' : ''}`}>
                {phase === 'running' ? 'MONITORING' : 'MITIGATING'}
              </span>
              {latestEvent ? (
                <>
                  <span className={`incident-feed-node is-${latestEvent.severity}`}>
                    {latestEvent.nodeId.toUpperCase()}
                  </span>
                  <span className="incident-strip-desc">{latestEvent.description}</span>
                </>
              ) : (
                <span className="incident-strip-desc">Nominal traffic passing through pipeline</span>
              )}
            </div>
            <span className="incident-strip-trigger tabular">{triggerStatus}</span>
          </>
        ) : (
          <span className="incident-strip-desc">
            {phase === 'briefing'
              ? `${scenario.subtitle} — review briefing and start`
              : phase === 'decision'
                ? `Trigger fired at T+${sample.timeS.toFixed(1)}s — select response`
                : `Completed · ${scenario.title}`}
          </span>
        )}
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
          incidentCallouts={phase !== 'briefing' && phase !== 'complete' ? incidentCallouts : undefined}
          credStuffingActive={incidentCredStuffing}
          ddosActive={incidentDdos}
          wafEnabled={Boolean(def.waf?.enabled)}
          pendingPacketsRef={pendingPacketsRef}
          isPlaying={isPlaying}
        />

        {/* Briefing Overlay */}
        {phase === 'briefing' && (
          <div className="incident-overlay">
            <div className="incident-card">
              <div className="incident-head">
                <div className="incident-eyebrow is-ac">
                  <span className="dot" />
                  <span>Incident Briefing</span>
                </div>
                <h2 className="incident-title">{scenario.title}</h2>
              </div>
              <div className="incident-body">
                <p style={{ margin: 0, fontSize: 13, color: 'var(--tx-2)', lineHeight: 1.6 }}>
                  {scenario.briefing}
                </p>
                <div className="incident-meta-row">
                  <div className="incident-meta-cell">
                    <span>Seed</span>
                    <strong>{seed}</strong>
                  </div>
                  <div className="incident-meta-cell">
                    <span>Topology</span>
                    <strong>{scenario.preset}</strong>
                  </div>
                  <div className="incident-meta-cell">
                    <span>Trigger</span>
                    <strong>
                      {scenario.trigger.kind} ≥ {scenario.trigger.value}
                    </strong>
                  </div>
                </div>
              </div>
              <div className="incident-foot">
                <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--dim)' }}>
                  Live simulation — decisions alter real engine state.
                </span>
                <button
                  type="button"
                  className="sys-btn active"
                  style={{ height: 32, padding: '0 16px', fontWeight: 600 }}
                  onClick={() => {
                    unlockSfx();
                    playUiAckSfx();
                    setPhase('running');
                  }}
                >
                  Start Incident
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Decision Trigger Overlay */}
        {phase === 'decision' && (
          <div className="incident-overlay">
            <div className="incident-card is-alert">
              <div className="incident-head">
                <div className="incident-eyebrow is-crit tabular">
                  <span className="dot" />
                  <span>Alert · Triggered at T+{sample.timeS.toFixed(1)}s</span>
                </div>
                <h2 className="incident-title">Choose incident response</h2>
                {affectedParts.length > 0 && (
                  <p className="incident-affected-line tabular">
                    <span className="incident-affected-label">AFFECTED:</span>{' '}
                    {affectedParts.slice(0, 4).map((part, idx) => (
                      <span
                        key={part.id}
                        className={part.severity === 'crit' ? 'is-crit' : 'is-warn'}
                      >
                        {idx > 0 ? ' · ' : ''}
                        {part.name} ({part.label})
                      </span>
                    ))}
                  </p>
                )}
              </div>

              <div className="incident-body" style={{ paddingTop: 14, paddingBottom: 6 }}>
                <div className="decision-grid">
                  <div className="decision-col">
                    <div className="decision-col-head">
                      <strong>01 · IMMEDIATE FIX</strong>
                      <span>Stop the bleeding</span>
                    </div>
                    <div className="decision-list">
                      {scenario.immediateChoices.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`choice-btn ${selectedImm.id === c.id ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedImm(c);
                            choiceSeqRef.current += 1;
                            onQuizChoiceChange?.(`imm:${c.id}:${choiceSeqRef.current}`);
                          }}
                        >
                          <span className="choice-radio" aria-hidden="true" />
                          <span className="choice-copy">
                            <strong>{c.label}</strong>
                            <span>{c.summary}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="decision-col">
                    <div className="decision-col-head">
                      <strong>02 · PERMANENT FIX</strong>
                      <span>Harden architecture</span>
                    </div>
                    <div className="decision-list">
                      {scenario.permanentChoices.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`choice-btn accent-ok ${selectedPerm.id === c.id ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedPerm(c);
                            choiceSeqRef.current += 1;
                            onQuizChoiceChange?.(`perm:${c.id}:${choiceSeqRef.current}`);
                          }}
                        >
                          <span className="choice-radio" aria-hidden="true" />
                          <span className="choice-copy">
                            <strong>{c.label}</strong>
                            <span>{c.summary}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="incident-foot">
                <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--dim)' }}>
                  No scripted outcomes — the engine plays out your exact choices live.
                </span>
                <button
                  type="button"
                  className="sys-btn active"
                  style={{ height: 32, padding: '0 16px', fontWeight: 600 }}
                  onClick={handleApplyChoices}
                >
                  Apply &amp; Resume
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Counterfactual Debrief & Post-Mortem */}
        {phase === 'complete' && evaluation && (
          <div className="incident-overlay">
            <div className="incident-card is-debrief">
              <div className="incident-head">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div className="incident-eyebrow is-ok tabular">
                    <span className="dot" />
                    <span>Debrief · Seed {evaluation.seed}</span>
                  </div>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ok)', fontWeight: 700 }} className="tabular">
                    Score {evaluation.compositeScore}/100 · Grade {evaluation.hardeningGrade}
                  </span>
                </div>
                <h2 className="incident-title">{evaluation.scenarioTitle}</h2>
              </div>

              <div className="incident-body">
                <div className="kpi-strip">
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

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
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
              </div>

              <div className="incident-foot">
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="sys-btn" onClick={handleDownloadMd}>
                    Export .md
                  </button>
                  <button type="button" className="sys-btn" onClick={handleDownloadJson}>
                    Export .json
                  </button>
                  <button type="button" className="sys-btn" onClick={() => void handleCopyMd()}>
                    {copyStatus ? copyStatus : 'Copy MD'}
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="sys-btn" onClick={() => resetIncident(scenario)}>
                    Retry
                  </button>
                  <button
                    type="button"
                    className="sys-btn active"
                    onClick={() => handleSelectScenario((scenarioIdx + 1) % SCENARIOS.length)}
                  >
                    Next Scenario
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <TelemetryDock history={history} latest={sample} events={events} />

      {pendingAction && (
        <ConfirmDialog
          title={pendingAction.kind === 'reset' ? 'Reset active incident quiz?' : 'Switch incident scenario?'}
          message={
            pendingAction.kind === 'reset'
              ? 'Restarting now will erase your current incident run and choices.'
              : 'Switching scenarios now will abandon your current incident run and quiz progress.'
          }
          confirmLabel={pendingAction.kind === 'reset' ? 'Reset Quiz' : 'Switch Scenario'}
          onCancel={() => setPendingAction(null)}
          onConfirm={() => {
            const act = pendingAction;
            setPendingAction(null);
            if (act.kind === 'reset') resetIncident(scenario);
            else applySelectScenario(act.idx);
          }}
        />
      )}
    </div>
  );
}
