import botnetFloodRaw from './botnet-flood.json';
import credentialStuffingRaw from './credential-stuffing.json';
import flakyPaymentApiRaw from './flaky-payment-api.json';
import messagingStormRaw from './messaging-storm.json';
import midnightFlashSaleRaw from './midnight-flash-sale.json';
import universityEnrollmentRaw from './university-enrollment.json';
import { validateScenario, type ScenarioDefinition } from './schema';

export const SCENARIOS: readonly ScenarioDefinition[] = [
  validateScenario(midnightFlashSaleRaw),
  validateScenario(botnetFloodRaw),
  validateScenario(flakyPaymentApiRaw),
  validateScenario(messagingStormRaw),
  validateScenario(universityEnrollmentRaw),
  validateScenario(credentialStuffingRaw),
];

export {
  ScenarioValidationError,
  validateScenario,
  type ScenarioChoice,
  type ScenarioChoiceEffects,
  type ScenarioDefinition,
  type ScenarioPresetId,
  type ScenarioTimedEvent,
  type ScenarioTrigger,
} from './schema';

export {
  applyChoiceEffects,
  applyTimedEvent,
  buildPostMortem,
  buildScenarioConfig,
  checkTriggerFired,
  evaluateIncident,
  formatPostMortemJson,
  formatPostMortemMarkdown,
  gradeHardening,
  runScenarioHeadless,
  summarizeRun,
  type HardeningGrade,
  type HeadlessRunOptions,
  type IncidentEvaluation,
  type PostMortemReport,
  type RunMetricsSummary,
} from './runner';
