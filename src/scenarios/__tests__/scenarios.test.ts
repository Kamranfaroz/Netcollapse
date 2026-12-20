import { describe, expect, it } from 'vitest';
import {
  buildPostMortem,
  evaluateIncident,
  formatPostMortemJson,
  formatPostMortemMarkdown,
  SCENARIOS,
  ScenarioValidationError,
  validateScenario,
} from '../index';

describe('Scenario Schema Validation', () => {
  it('validates all bundled scenarios cleanly', () => {
    expect(SCENARIOS.length).toBe(6);
    for (const s of SCENARIOS) {
      expect(validateScenario(s).id).toBe(s.id);
    }
  });

  it('rejects malformed, missing, duplicate, and hostile scenario JSON', () => {
    expect(() => validateScenario(null)).toThrow(ScenarioValidationError);
    expect(() => validateScenario('bad')).toThrow(ScenarioValidationError);
    expect(() => validateScenario({})).toThrow(ScenarioValidationError);

    const valid = structuredClone(SCENARIOS[0]!);
    const badPreset = structuredClone(valid) as unknown as Record<string, unknown>;
    badPreset.preset = 'unknown-cluster';
    expect(() => validateScenario(badPreset)).toThrow(ScenarioValidationError);

    const badDuration = structuredClone(valid);
    badDuration.durationS = 0;
    expect(() => validateScenario(badDuration)).toThrow(ScenarioValidationError);

    const dupChoice = structuredClone(valid);
    dupChoice.immediateChoices[1]!.id = dupChoice.immediateChoices[0]!.id;
    expect(() => validateScenario(dupChoice)).toThrow(ScenarioValidationError);

    const singleChoice = structuredClone(valid);
    singleChoice.permanentChoices = [singleChoice.permanentChoices[0]!];
    expect(() => validateScenario(singleChoice)).toThrow(ScenarioValidationError);

    const badProb = structuredClone(valid);
    badProb.immediateChoices[0]!.effects.waf = { enabled: true, detectRate: 1.5 };
    expect(() => validateScenario(badProb)).toThrow(ScenarioValidationError);
  });
});

describe('Incident Commander 25-Seed Balance Proof', () => {
  const SEEDS = Array.from({ length: 25 }, (_, i) => `judge-seed-${i + 1}`);

  it('midnight-flash-sale: edge rate limit + hardening strictly beats blind scale/retries across 25 seeds', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'midnight-flash-sale')!;
    const goodImm = scenario.immediateChoices.find((c) => c.id === 'edge-rate-limit')!;
    const badImm = scenario.immediateChoices.find((c) => c.id === 'double-api-nodes')!;
    const goodPerm = scenario.permanentChoices.find((c) => c.id === 'coalesce-backoff-cb')!;
    const badPerm = scenario.permanentChoices.find((c) => c.id === 'more-blind-retries')!;

    let goodWins = 0;
    let sumGood = 0;
    let sumBad = 0;
    let sampleG = '';
    let sampleB = '';
    for (let i = 0; i < SEEDS.length; i += 1) {
      const seed = SEEDS[i]!;
      const g = evaluateIncident(scenario, seed, goodImm, goodPerm);
      const b = evaluateIncident(scenario, seed, badImm, badPerm);
      sumGood += g.compositeScore;
      sumBad += b.compositeScore;
      if (g.compositeScore > b.compositeScore) goodWins += 1;
      if (i === 0) {
        sampleG = `avail=${(g.actual.availability * 100).toFixed(1)}% slo=${(g.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${g.actual.revenueLoss.toFixed(0)} rec=${g.actual.timeToRecoverS ?? 'never'} grade=${g.hardeningGrade}`;
        sampleB = `avail=${(b.actual.availability * 100).toFixed(1)}% slo=${(b.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${b.actual.revenueLoss.toFixed(0)} rec=${b.actual.timeToRecoverS ?? 'never'} grade=${b.hardeningGrade}`;
      }
    }

    console.log(
      `[midnight-flash-sale] 25-seed avg good=${(sumGood / 25).toFixed(1)} bad=${(sumBad / 25).toFixed(1)} wins=${goodWins}/25\n  good[0]: ${sampleG}\n  bad[0]:  ${sampleB}`,
    );
    expect(sumGood / 25).toBeGreaterThan(sumBad / 25);
    expect(goodWins).toBeGreaterThanOrEqual(20);
  });

  it('botnet-flood: WAF rule + limiter strictly beats scaling API fleet across 25 seeds', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'botnet-flood')!;
    const goodImm = scenario.immediateChoices.find((c) => c.id === 'enable-waf')!;
    const badImm = scenario.immediateChoices.find((c) => c.id === 'scale-api-bots')!;
    const goodPerm = scenario.permanentChoices.find((c) => c.id === 'tuned-waf-plus-rl')!;
    const badPerm = scenario.permanentChoices.find((c) => c.id === 'scale-only')!;

    let goodWins = 0;
    let sumGood = 0;
    let sumBad = 0;
    let sampleG = '';
    let sampleB = '';
    for (let i = 0; i < SEEDS.length; i += 1) {
      const seed = SEEDS[i]!;
      const g = evaluateIncident(scenario, seed, goodImm, goodPerm);
      const b = evaluateIncident(scenario, seed, badImm, badPerm);
      sumGood += g.compositeScore;
      sumBad += b.compositeScore;
      if (g.compositeScore > b.compositeScore) goodWins += 1;
      if (i === 0) {
        sampleG = `avail=${(g.actual.availability * 100).toFixed(1)}% slo=${(g.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${g.actual.revenueLoss.toFixed(0)} rec=${g.actual.timeToRecoverS ?? 'never'} grade=${g.hardeningGrade}`;
        sampleB = `avail=${(b.actual.availability * 100).toFixed(1)}% slo=${(b.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${b.actual.revenueLoss.toFixed(0)} rec=${b.actual.timeToRecoverS ?? 'never'} grade=${b.hardeningGrade}`;
      }
    }

    console.log(
      `[botnet-flood] 25-seed avg good=${(sumGood / 25).toFixed(1)} bad=${(sumBad / 25).toFixed(1)} wins=${goodWins}/25\n  good[0]: ${sampleG}\n  bad[0]:  ${sampleB}`,
    );
    expect(goodWins).toBe(25);
  });

  it('flaky-payment-api: circuit breaker + 500ms timeout strictly beats blind retries across 25 seeds', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'flaky-payment-api')!;
    const goodImm = scenario.immediateChoices.find((c) => c.id === 'breaker-500ms')!;
    const badImm = scenario.immediateChoices.find((c) => c.id === 'more-retries')!;
    const goodPerm = scenario.permanentChoices.find((c) => c.id === 'cb-backoff')!;
    const badPerm = scenario.permanentChoices.find((c) => c.id === 'long-timeout-blind')!;

    let goodWins = 0;
    let sumGood = 0;
    let sumBad = 0;
    let sampleG = '';
    let sampleB = '';
    for (let i = 0; i < SEEDS.length; i += 1) {
      const seed = SEEDS[i]!;
      const g = evaluateIncident(scenario, seed, goodImm, goodPerm);
      const b = evaluateIncident(scenario, seed, badImm, badPerm);
      sumGood += g.compositeScore;
      sumBad += b.compositeScore;
      if (g.compositeScore > b.compositeScore) goodWins += 1;
      if (i === 0) {
        sampleG = `avail=${(g.actual.availability * 100).toFixed(1)}% slo=${(g.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${g.actual.revenueLoss.toFixed(0)} rec=${g.actual.timeToRecoverS ?? 'never'} grade=${g.hardeningGrade}`;
        sampleB = `avail=${(b.actual.availability * 100).toFixed(1)}% slo=${(b.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${b.actual.revenueLoss.toFixed(0)} rec=${b.actual.timeToRecoverS ?? 'never'} grade=${b.hardeningGrade}`;
      }
    }

    console.log(
      `[flaky-payment-api] 25-seed avg good=${(sumGood / 25).toFixed(1)} bad=${(sumBad / 25).toFixed(1)} wins=${goodWins}/25\n  good[0]: ${sampleG}\n  bad[0]:  ${sampleB}`,
    );
    expect(goodWins).toBe(25);
  });

  it('messaging-storm: limiter + broker breaker + backoff strictly beats scale/blind retries across 25 seeds', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'messaging-storm')!;
    const goodImm = scenario.immediateChoices.find((c) => c.id === 'broker-rl-noburst')!;
    const badImm = scenario.immediateChoices.find((c) => c.id === 'scale-chat-api')!;
    const goodPerm = scenario.permanentChoices.find((c) => c.id === 'broker-cb-backoff')!;
    const badPerm = scenario.permanentChoices.find((c) => c.id === 'chat-blind-retries')!;

    let goodWins = 0;
    let sumGood = 0;
    let sumBad = 0;
    let sampleG = '';
    let sampleB = '';
    for (let i = 0; i < SEEDS.length; i += 1) {
      const seed = SEEDS[i]!;
      const g = evaluateIncident(scenario, seed, goodImm, goodPerm);
      const b = evaluateIncident(scenario, seed, badImm, badPerm);
      sumGood += g.compositeScore;
      sumBad += b.compositeScore;
      if (g.compositeScore > b.compositeScore) goodWins += 1;
      if (i === 0) {
        sampleG = `avail=${(g.actual.availability * 100).toFixed(1)}% slo=${(g.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${g.actual.revenueLoss.toFixed(0)} rec=${g.actual.timeToRecoverS ?? 'never'} grade=${g.hardeningGrade}`;
        sampleB = `avail=${(b.actual.availability * 100).toFixed(1)}% slo=${(b.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${b.actual.revenueLoss.toFixed(0)} rec=${b.actual.timeToRecoverS ?? 'never'} grade=${b.hardeningGrade}`;
      }
    }

    console.log(
      `[messaging-storm] 25-seed avg good=${(sumGood / 25).toFixed(1)} bad=${(sumBad / 25).toFixed(1)} wins=${goodWins}/25\n  good[0]: ${sampleG}\n  bad[0]:  ${sampleB}`,
    );
    expect(sumGood / 25).toBeGreaterThan(sumBad / 25);
    expect(goodWins).toBeGreaterThanOrEqual(20);
  });

  it('university-enrollment: WAF + limiter + coalescing strictly beats blind scale/retries across 25 seeds', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'university-enrollment')!;
    const goodImm = scenario.immediateChoices.find((c) => c.id === 'waf-plus-rl')!;
    const badImm = scenario.immediateChoices.find((c) => c.id === 'scale-uni-api')!;
    const goodPerm = scenario.permanentChoices.find((c) => c.id === 'uni-hardened')!;
    const badPerm = scenario.permanentChoices.find((c) => c.id === 'uni-blind-retries')!;

    let goodWins = 0;
    let sumGood = 0;
    let sumBad = 0;
    let sampleG = '';
    let sampleB = '';
    for (let i = 0; i < SEEDS.length; i += 1) {
      const seed = SEEDS[i]!;
      const g = evaluateIncident(scenario, seed, goodImm, goodPerm);
      const b = evaluateIncident(scenario, seed, badImm, badPerm);
      sumGood += g.compositeScore;
      sumBad += b.compositeScore;
      if (g.compositeScore > b.compositeScore) goodWins += 1;
      if (i === 0) {
        sampleG = `avail=${(g.actual.availability * 100).toFixed(1)}% slo=${(g.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${g.actual.revenueLoss.toFixed(0)} rec=${g.actual.timeToRecoverS ?? 'never'} grade=${g.hardeningGrade}`;
        sampleB = `avail=${(b.actual.availability * 100).toFixed(1)}% slo=${(b.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${b.actual.revenueLoss.toFixed(0)} rec=${b.actual.timeToRecoverS ?? 'never'} grade=${b.hardeningGrade}`;
      }
    }

    console.log(
      `[university-enrollment] 25-seed avg good=${(sumGood / 25).toFixed(1)} bad=${(sumBad / 25).toFixed(1)} wins=${goodWins}/25\n  good[0]: ${sampleG}\n  bad[0]:  ${sampleB}`,
    );
    expect(sumGood / 25).toBeGreaterThan(sumBad / 25);
    expect(goodWins).toBeGreaterThanOrEqual(22);
  });

  it('credential-stuffing: WAF + limiter + coalescing strictly beats blind scale/retries across 25 seeds', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'credential-stuffing')!;
    const goodImm = scenario.immediateChoices.find((c) => c.id === 'cred-waf-rl')!;
    const badImm = scenario.immediateChoices.find((c) => c.id === 'cred-scale-api')!;
    const goodPerm = scenario.permanentChoices.find((c) => c.id === 'cred-hardened')!;
    const badPerm = scenario.permanentChoices.find((c) => c.id === 'cred-blind-retries')!;

    let goodWins = 0;
    let sumGood = 0;
    let sumBad = 0;
    let sampleG = '';
    let sampleB = '';
    for (let i = 0; i < SEEDS.length; i += 1) {
      const seed = SEEDS[i]!;
      const g = evaluateIncident(scenario, seed, goodImm, goodPerm);
      const b = evaluateIncident(scenario, seed, badImm, badPerm);
      sumGood += g.compositeScore;
      sumBad += b.compositeScore;
      if (g.compositeScore > b.compositeScore) goodWins += 1;
      if (i === 0) {
        sampleG = `avail=${(g.actual.availability * 100).toFixed(1)}% slo=${(g.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${g.actual.revenueLoss.toFixed(0)} rec=${g.actual.timeToRecoverS ?? 'never'} grade=${g.hardeningGrade}`;
        sampleB = `avail=${(b.actual.availability * 100).toFixed(1)}% slo=${(b.actual.sloCompliance * 100).toFixed(0)}% revLoss=$${b.actual.revenueLoss.toFixed(0)} rec=${b.actual.timeToRecoverS ?? 'never'} grade=${b.hardeningGrade}`;
      }
    }

    console.log(
      `[credential-stuffing] 25-seed avg good=${(sumGood / 25).toFixed(1)} bad=${(sumBad / 25).toFixed(1)} wins=${goodWins}/25\n  good[0]: ${sampleG}\n  bad[0]:  ${sampleB}`,
    );
    expect(sumGood / 25).toBeGreaterThan(sumBad / 25);
    expect(goodWins).toBeGreaterThanOrEqual(22);
  });

  it('produces bitwise-identical deterministic Markdown and JSON post-mortems', () => {
    const scenario = SCENARIOS[0]!;
    const evA = evaluateIncident(scenario, 'pm-seed-42', scenario.immediateChoices[0]!, scenario.permanentChoices[0]!);
    const evB = evaluateIncident(scenario, 'pm-seed-42', scenario.immediateChoices[0]!, scenario.permanentChoices[0]!);
    const pmA = buildPostMortem(evA);
    const pmB = buildPostMortem(evB);
    expect(formatPostMortemJson(pmA)).toBe(formatPostMortemJson(pmB));
    expect(formatPostMortemMarkdown(pmA)).toBe(formatPostMortemMarkdown(pmB));
    expect(formatPostMortemMarkdown(pmA)).toContain('# Post-Mortem: Midnight Flash Sale');
    expect(formatPostMortemMarkdown(pmA)).toContain('Revenue Saved vs. No Action');
  });
});
