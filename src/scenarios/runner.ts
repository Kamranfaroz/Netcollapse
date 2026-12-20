import {
  createEcommerceCheckoutPreset,
  createMessagingAppPreset,
  createPaymentGatewayPreset,
  createReadHeavyCatalogPreset,
  createUniversityPortalPreset,
  SimulationEngine,
  type CircuitBreakerConfig,
  type DefencesPatch,
  type MetricSample,
  type SimConfig,
  type SimEventLogEntry,
} from '../sim';
import type {
  ScenarioChoice,
  ScenarioChoiceEffects,
  ScenarioDefinition,
  ScenarioTimedEvent,
} from './schema';

export function buildScenarioConfig(scenario: ScenarioDefinition, seed: number | string): SimConfig {
  const base =
    scenario.preset === 'payment-gateway'
      ? createPaymentGatewayPreset(seed)
      : scenario.preset === 'read-heavy-catalog'
        ? createReadHeavyCatalogPreset(seed)
        : scenario.preset === 'messaging-app'
          ? createMessagingAppPreset(seed)
          : scenario.preset === 'university-portal'
            ? createUniversityPortalPreset(seed)
            : createEcommerceCheckoutPreset(seed);

  base.id = scenario.id;
  base.arrivals = scenario.arrivals.map((a) => ({ ...a }));
  base.baselineP95Ms = scenario.baselineP95Ms;
  base.revenuePerRequest = scenario.revenuePerRequest;
  base.maxHistorySamples = Math.max(240, Math.ceil(scenario.durationS / 0.5) + 4);

  if (scenario.initialDefences) {
    base.defences = {
      ...base.defences,
      ...scenario.initialDefences,
      retry: scenario.initialDefences.retry
        ? { ...base.defences.retry, ...scenario.initialDefences.retry }
        : { ...base.defences.retry },
    };
  }

  if (scenario.nodeOverrides) {
    const ovMap = new Map(scenario.nodeOverrides.map((o) => [o.nodeId, o]));
    base.nodes = base.nodes.map((n) => {
      const ov = ovMap.get(n.id);
      if (!ov) return n;
      return {
        ...n,
        ...(ov.workers !== undefined ? { workers: ov.workers } : {}),
        ...(ov.serviceRate !== undefined ? { serviceRate: ov.serviceRate } : {}),
        ...(ov.queueCap !== undefined ? { queueCap: ov.queueCap } : {}),
        ...(ov.timeoutS !== undefined ? { timeoutS: ov.timeoutS } : {}),
      };
    });
  }

  if (scenario.cacheHotKeyHitRate !== undefined && base.pipeline?.cache) {
    base.pipeline = {
      ...base.pipeline,
      cache: { ...base.pipeline.cache, hotKeyHitRate: scenario.cacheHotKeyHitRate },
    };
  }

  if (scenario.initialNodeTimeouts) {
    const map = new Map(scenario.initialNodeTimeouts.map((t) => [t.nodeId, t.timeoutS]));
    base.nodes = base.nodes.map((n) => {
      const override = map.get(n.id);
      return override !== undefined ? { ...n, timeoutS: override } : n;
    });
  }

  return base;
}

export function applyTimedEvent(engine: SimulationEngine, ev: ScenarioTimedEvent): void {
  if (ev.kind === 'ddos') {
    engine.injectDdos(ev.ratePerS ?? 200, ev.durationS ?? 20);
  } else if (ev.kind === 'cacheExpire') {
    engine.injectCacheExpire();
  } else if (ev.kind === 'latencySpike' && ev.nodeId) {
    engine.injectLatencySpike(ev.nodeId, ev.factor ?? 6, ev.durationS ?? 20);
  } else if (ev.kind === 'nodeCrash' && ev.nodeId) {
    engine.injectNodeCrash(ev.nodeId, ev.durationS ?? 10);
  } else if (ev.kind === 'retryStorm') {
    engine.injectRetryStorm(ev.durationS ?? 15, ev.nodeId, ev.factor ?? 6);
  } else if (ev.kind === 'credStuffing') {
    engine.injectCredentialStuffing(ev.ratePerS ?? 180, ev.durationS ?? 20, ev.nodeId);
  }
}

export function applyChoiceEffects(engine: SimulationEngine, effects: ScenarioChoiceEffects): void {
  const current = engine.getDefences();
  const patch: DefencesPatch = {};

  if (effects.dropAllTraffic) {
    patch.rateLimiter = { enabled: true, ratePerS: 1, burst: 1 };
    patch.retry = { policy: 'none', maxRetries: 0, baseS: 0 };
  }
  if (effects.rateLimiter) {
    patch.rateLimiter = { ...effects.rateLimiter };
  }
  if (effects.waf) {
    patch.waf = { ...effects.waf };
  }
  if (effects.autoScaler) {
    patch.autoScaler = { ...effects.autoScaler };
  }
  if (effects.cacheCoalescing !== undefined) {
    patch.cacheCoalescing = effects.cacheCoalescing;
  }
  if (effects.retry) {
    patch.retry = { ...effects.retry };
  }
  if (effects.circuitBreaker) {
    const existing = current.circuitBreakers ?? [];
    const others = existing.filter((c) => c.targetNodeId !== effects.circuitBreaker!.targetNodeId);
    const updated: CircuitBreakerConfig[] = [...others, { ...effects.circuitBreaker }];
    patch.circuitBreakers = updated;
  }

  if (Object.keys(patch).length > 0) {
    engine.updateDefences(patch);
  }
  if (effects.nodeTimeouts) {
    for (const nt of effects.nodeTimeouts) {
      engine.updateNodeTimeout(nt.nodeId, nt.timeoutS);
    }
  }
  if (effects.scaleApiTo !== undefined) {
    engine.scaleApiNodesImmediate(effects.scaleApiTo);
  }
}

export function checkTriggerFired(
  scenario: ScenarioDefinition,
  sample: MetricSample,
): boolean {
  if (sample.timeS < scenario.trigger.minTimeS) return false;
  if (scenario.trigger.kind === 'time') return sample.timeS >= scenario.trigger.value;
  if (scenario.trigger.kind === 'errorRate') return sample.errorRate >= scenario.trigger.value;
  return sample.p95Ms >= scenario.trigger.value;
}

export type HardeningGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface RunMetricsSummary {
  availability: number;
  rawAvailability: number;
  sloCompliance: number;
  timeToRecoverS: number | null;
  peakErrorRate: number;
  peakP95Ms: number;
  meanP95Ms: number;
  revenueLoss: number;
  succeededTotal: number;
  failedTotal: number;
  droppedTotal: number;
  blockedTotal: number;
  legitArrivalsTotal: number;
  arrivalsTotal: number;
  history: readonly MetricSample[];
  events: readonly SimEventLogEntry[];
}

export function summarizeRun(
  history: readonly MetricSample[],
  events: readonly SimEventLogEntry[],
  baselineP95Ms: number,
  triggerTimeS: number | null,
): RunMetricsSummary {
  const latest = history[history.length - 1];
  if (!latest) {
    return {
      availability: 1,
      rawAvailability: 1,
      sloCompliance: 1,
      timeToRecoverS: 0,
      peakErrorRate: 0,
      peakP95Ms: 0,
      meanP95Ms: 0,
      revenueLoss: 0,
      succeededTotal: 0,
      failedTotal: 0,
      droppedTotal: 0,
      blockedTotal: 0,
      legitArrivalsTotal: 0,
      arrivalsTotal: 0,
      history,
      events,
    };
  }

  let peakErrorRate = 0;
  let peakP95Ms = 0;
  let sumP95 = 0;
  let peakErrIdx = 0;
  let sloOkSamples = 0;
  for (let i = 0; i < history.length; i += 1) {
    const s = history[i]!;
    if (s.errorRate > peakErrorRate) {
      peakErrorRate = s.errorRate;
      peakErrIdx = i;
    }
    if (s.p95Ms > peakP95Ms) peakP95Ms = s.p95Ms;
    if (s.p95Ms <= baselineP95Ms * 3) sloOkSamples += 1;
    sumP95 += s.p95Ms;
  }
  const sloCompliance = history.length > 0 ? sloOkSamples / history.length : 1;

  // First time after the incident begins when errorRate < 1% and p95 < 2x baseline continuously for 10s.
  const searchStartS = triggerTimeS ?? history[peakErrIdx]?.timeS ?? 0;
  let healthySinceS: number | null = null;
  let timeToRecoverS: number | null = null;
  for (const s of history) {
    if (s.timeS < searchStartS) continue;
    const isHealthy = s.errorRate < 0.01 && s.p95Ms < baselineP95Ms * 2;
    if (isHealthy) {
      if (healthySinceS === null) healthySinceS = s.timeS;
      if (s.timeS - healthySinceS >= 10) {
        timeToRecoverS = Math.max(0, healthySinceS - searchStartS);
        break;
      }
    } else {
      healthySinceS = null;
    }
  }

  const legitDenom = Math.max(1, latest.legitArrivalsTotal);
  const rawDenom = Math.max(1, latest.arrivalsTotal);

  return {
    availability: Math.min(1, latest.succeededTotal / legitDenom),
    rawAvailability: Math.min(1, latest.succeededTotal / rawDenom),
    sloCompliance,
    timeToRecoverS,
    peakErrorRate,
    peakP95Ms,
    meanP95Ms: history.length > 0 ? sumP95 / history.length : 0,
    revenueLoss: latest.revenueLoss,
    succeededTotal: latest.succeededTotal,
    failedTotal: latest.failedTotal,
    droppedTotal: latest.droppedTotal,
    blockedTotal: latest.blockedTotal,
    legitArrivalsTotal: latest.legitArrivalsTotal,
    arrivalsTotal: latest.arrivalsTotal,
    history,
    events,
  };
}

export interface HeadlessRunOptions {
  immediateChoice?: ScenarioChoice;
  permanentChoice?: ScenarioChoice;
  /** If true, apply permanent choice at t=0 (used for Day-0 Hardened counterfactual). */
  applyPermanentAtZero?: boolean;
  /** Override trigger application time (used when grading live player runs). */
  triggerAtS?: number;
}

export function runScenarioHeadless(
  scenario: ScenarioDefinition,
  seed: number | string,
  opts: HeadlessRunOptions = {},
): { summary: RunMetricsSummary; triggerTimeS: number | null } {
  const engine = new SimulationEngine(buildScenarioConfig(scenario, seed));

  if (opts.applyPermanentAtZero && opts.permanentChoice) {
    applyChoiceEffects(engine, opts.permanentChoice.effects);
  }

  const pendingEvents = [...scenario.timedEvents].sort((a, b) => a.timeS - b.timeS);
  let evIdx = 0;
  let triggerTimeS: number | null = null;
  let choicesApplied = false;

  const stepS = 0.5;
  for (let t = stepS; t <= scenario.durationS + 1e-9; t += stepS) {
    const target = Math.min(scenario.durationS, Number(t.toFixed(3)));
    while (evIdx < pendingEvents.length && pendingEvents[evIdx]!.timeS <= target) {
      const ev = pendingEvents[evIdx]!;
      engine.runUntil(ev.timeS);
      applyTimedEvent(engine, ev);
      evIdx += 1;
    }

    engine.runUntil(target);
    const sample = engine.getLatestSample();

    if (!choicesApplied && (opts.immediateChoice || (opts.permanentChoice && !opts.applyPermanentAtZero))) {
      const shouldFire =
        opts.triggerAtS !== undefined
          ? target >= opts.triggerAtS
          : checkTriggerFired(scenario, sample);
      if (shouldFire) {
        triggerTimeS = target;
        choicesApplied = true;
        if (opts.immediateChoice) applyChoiceEffects(engine, opts.immediateChoice.effects);
        if (opts.permanentChoice && !opts.applyPermanentAtZero) {
          applyChoiceEffects(engine, opts.permanentChoice.effects);
        }
      }
    }
  }

  const summary = summarizeRun(
    engine.getHistory(),
    engine.getEventLog(),
    scenario.baselineP95Ms,
    triggerTimeS,
  );
  return { summary, triggerTimeS };
}

export function gradeHardening(baselinePeakErr: number, hardenedPeakErr: number, baselinePeakP95: number, hardenedPeakP95: number): HardeningGrade {
  const errReduction =
    baselinePeakErr > 0.01 ? (baselinePeakErr - hardenedPeakErr) / baselinePeakErr : 0;
  const latReduction =
    baselinePeakP95 > 1 ? (baselinePeakP95 - hardenedPeakP95) / baselinePeakP95 : 0;
  const combined = Math.max(errReduction, errReduction * 0.7 + latReduction * 0.3);

  if (combined >= 0.7 || (baselinePeakErr > 0.1 && hardenedPeakErr <= 0.04)) return 'A';
  if (combined >= 0.45 || (baselinePeakErr > 0.1 && hardenedPeakErr <= 0.1)) return 'B';
  if (combined >= 0.25) return 'C';
  if (combined >= 0.1) return 'D';
  return 'F';
}

export interface IncidentEvaluation {
  scenarioId: string;
  scenarioTitle: string;
  seed: string;
  triggerTimeS: number | null;
  immediateChoice: ScenarioChoice;
  permanentChoice: ScenarioChoice;
  actual: RunMetricsSummary;
  baseline: RunMetricsSummary;
  hardened: RunMetricsSummary;
  revenueSaved: number;
  hardeningGrade: HardeningGrade;
  errorReductionPct: number;
  compositeScore: number;
}

export function evaluateIncident(
  scenario: ScenarioDefinition,
  seed: number | string,
  immediateChoice: ScenarioChoice,
  permanentChoice: ScenarioChoice,
  liveActual?: { summary: RunMetricsSummary; triggerTimeS: number | null },
): IncidentEvaluation {
  const actualRun =
    liveActual ??
    runScenarioHeadless(scenario, seed, { immediateChoice, permanentChoice });
  const baselineRun = runScenarioHeadless(scenario, seed);
  const hardenedRun = runScenarioHeadless(scenario, seed, {
    permanentChoice,
    applyPermanentAtZero: true,
  });

  const revenueSaved = baselineRun.summary.revenueLoss - actualRun.summary.revenueLoss;
  const hardeningGrade = gradeHardening(
    baselineRun.summary.peakErrorRate,
    hardenedRun.summary.peakErrorRate,
    baselineRun.summary.peakP95Ms,
    hardenedRun.summary.peakP95Ms,
  );
  const errorReductionPct =
    baselineRun.summary.peakErrorRate > 0.001
      ? ((baselineRun.summary.peakErrorRate - hardenedRun.summary.peakErrorRate) /
          baselineRun.summary.peakErrorRate) *
        100
      : 0;

  // Transparent SRE composite score (0..100) derived strictly from engine outputs.
  const availScore = actualRun.summary.availability * 35;
  const sloScore = actualRun.summary.sloCompliance * 20;
  const revRatio =
    baselineRun.summary.revenueLoss > 0
      ? Math.max(0, Math.min(1, revenueSaved / baselineRun.summary.revenueLoss))
      : 1;
  const revScore = revRatio * 15;
  const recoverScore =
    actualRun.summary.timeToRecoverS !== null
      ? Math.max(0, 1 - actualRun.summary.timeToRecoverS / scenario.durationS) * 15
      : 0;
  const gradePoints: Record<HardeningGrade, number> = { A: 15, B: 12, C: 8, D: 4, F: 0 };
  const compositeScore = Math.round(availScore + sloScore + revScore + recoverScore + gradePoints[hardeningGrade]);

  return {
    scenarioId: scenario.id,
    scenarioTitle: scenario.title,
    seed: String(seed),
    triggerTimeS: actualRun.triggerTimeS,
    immediateChoice,
    permanentChoice,
    actual: actualRun.summary,
    baseline: baselineRun.summary,
    hardened: hardenedRun.summary,
    revenueSaved,
    hardeningGrade,
    errorReductionPct,
    compositeScore,
  };
}

export interface PostMortemReport {
  scenarioId: string;
  title: string;
  seed: string;
  rootCause: string;
  immediateAction: string;
  permanentAction: string;
  scores: {
    compositeScore: number;
    availabilityPct: number;
    timeToRecoverS: number | null;
    revenueLossUsd: number;
    revenueSavedUsd: number;
    peakErrorRatePct: number;
    peakP95Ms: number;
    hardeningGrade: HardeningGrade;
    hardenedPeakErrorReductionPct: number;
  };
  counterfactual: {
    baselineRevenueLossUsd: number;
    baselinePeakErrorRatePct: number;
    hardenedRevenueLossUsd: number;
    hardenedPeakErrorRatePct: number;
  };
  timeline: Array<{ timeS: number; severity: string; message: string }>;
}

function inferRootCause(events: readonly SimEventLogEntry[], actual: RunMetricsSummary): string {
  const satEvent = events.find((e) => e.category === 'saturation');
  const injEvent = events.find((e) => e.category === 'injection' || e.category === 'cache');
  const parts: string[] = [];
  if (injEvent) parts.push(injEvent.message);
  if (satEvent) parts.push(`Bottleneck reached: ${satEvent.message}`);
  if (parts.length === 0) {
    parts.push(
      `Peak error rate ${(actual.peakErrorRate * 100).toFixed(1)}% and p95 ${actual.peakP95Ms.toFixed(0)}ms observed during stress window.`,
    );
  }
  return parts.join('. ');
}

export function buildPostMortem(ev: IncidentEvaluation): PostMortemReport {
  return {
    scenarioId: ev.scenarioId,
    title: ev.scenarioTitle,
    seed: ev.seed,
    rootCause: inferRootCause(ev.actual.events, ev.actual),
    immediateAction: `${ev.immediateChoice.label} — ${ev.immediateChoice.summary}`,
    permanentAction: `${ev.permanentChoice.label} — ${ev.permanentChoice.summary}`,
    scores: {
      compositeScore: ev.compositeScore,
      availabilityPct: Number((ev.actual.availability * 100).toFixed(2)),
      timeToRecoverS: ev.actual.timeToRecoverS !== null ? Number(ev.actual.timeToRecoverS.toFixed(1)) : null,
      revenueLossUsd: Number(ev.actual.revenueLoss.toFixed(2)),
      revenueSavedUsd: Number(ev.revenueSaved.toFixed(2)),
      peakErrorRatePct: Number((ev.actual.peakErrorRate * 100).toFixed(2)),
      peakP95Ms: Number(ev.actual.peakP95Ms.toFixed(1)),
      hardeningGrade: ev.hardeningGrade,
      hardenedPeakErrorReductionPct: Number(ev.errorReductionPct.toFixed(1)),
    },
    counterfactual: {
      baselineRevenueLossUsd: Number(ev.baseline.revenueLoss.toFixed(2)),
      baselinePeakErrorRatePct: Number((ev.baseline.peakErrorRate * 100).toFixed(2)),
      hardenedRevenueLossUsd: Number(ev.hardened.revenueLoss.toFixed(2)),
      hardenedPeakErrorRatePct: Number((ev.hardened.peakErrorRate * 100).toFixed(2)),
    },
    timeline: ev.actual.events.slice(0, 40).map((e) => ({
      timeS: Number(e.timeS.toFixed(1)),
      severity: e.severity,
      message: e.message,
    })),
  };
}

export function formatPostMortemMarkdown(report: PostMortemReport): string {
  const recStr = report.scores.timeToRecoverS !== null ? `${report.scores.timeToRecoverS}s` : 'Not recovered';
  const lines = [
    `# Post-Mortem: ${report.title}`,
    '',
    `- **Scenario ID:** \`${report.scenarioId}\``,
    `- **Deterministic Seed:** \`${report.seed}\``,
    `- **Composite Score:** **${report.scores.compositeScore} / 100**`,
    `- **Hardening Grade:** **${report.scores.hardeningGrade}** (${report.scores.hardenedPeakErrorReductionPct}% peak error reduction when applied from T+0)`,
    '',
    '## Root Cause (Engine Events)',
    report.rootCause,
    '',
    '## Actions Taken',
    `- **Immediate Fix:** ${report.immediateAction}`,
    `- **Permanent Fix:** ${report.permanentAction}`,
    '',
    '## Counterfactual Comparison (Same Seed)',
    '| Run | Peak Error Rate | Revenue Loss | Availability | Time to Recover |',
    '| :--- | :---: | :---: | :---: | :---: |',
    `| Do-Nothing Baseline | ${report.counterfactual.baselinePeakErrorRatePct}% | $${report.counterfactual.baselineRevenueLossUsd} | — | — |`,
    `| Your Response | ${report.scores.peakErrorRatePct}% | $${report.scores.revenueLossUsd} | ${report.scores.availabilityPct}% | ${recStr} |`,
    `| Day-0 Hardened | ${report.counterfactual.hardenedPeakErrorRatePct}% | $${report.counterfactual.hardenedRevenueLossUsd} | — | — |`,
    '',
    `**Revenue Saved vs. No Action:** $${report.scores.revenueSavedUsd}`,
    '',
    '## Timeline',
    ...report.timeline.map((e) => `- \`T+${e.timeS.toFixed(1)}s\` [${e.severity.toUpperCase()}] ${e.message}`),
    '',
  ];
  return lines.join('\n');
}

export function formatPostMortemJson(report: PostMortemReport): string {
  return JSON.stringify(report, null, 2);
}
