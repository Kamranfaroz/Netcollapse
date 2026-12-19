import botnetFloodRaw from './botnet-flood.json';
import flakyPaymentApiRaw from './flaky-payment-api.json';
import midnightFlashSaleRaw from './midnight-flash-sale.json';
import { validateScenario, type ScenarioDefinition } from './schema';

export const SCENARIOS: readonly ScenarioDefinition[] = [
  validateScenario(midnightFlashSaleRaw),
  validateScenario(botnetFloodRaw),
  validateScenario(flakyPaymentApiRaw),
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
