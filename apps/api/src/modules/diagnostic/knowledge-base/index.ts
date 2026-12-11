import type { DiagnosticQuestion } from '@app/shared';
import {
  COMMON_DIAGNOSTIC_MODULES,
  COMMON_MODULES_BY_ID,
  type CommonModuleId,
  type DiagnosticCommonModule,
  type DiagnosticModuleQuestionTemplate,
} from './common-modules';
import {
  type CandidateRootCauseTemplate,
  DIAGNOSTIC_SCENARIOS,
  type DiagnosticScenarioDefinition,
  SCENARIOS_BY_ID,
  type ScenarioQuestionTemplate,
} from './scenarios';
import {
  type DetectedItSystem,
  detectEmployeeRangeFromText,
  detectIndustryFromText,
  detectItSystemsFromText,
  type ExtractedVolumeInfo,
  extractVolumeFromText,
  KB_VERSION,
  normalizeIndustry,
  TAXONOMY_CATALOG,
  type TaxonomyL1Family,
  type TaxonomyL2Process,
} from './taxonomy';

export {
  type CandidateRootCauseTemplate,
  COMMON_DIAGNOSTIC_MODULES,
  COMMON_MODULES_BY_ID,
  type CommonModuleId,
  type DetectedItSystem,
  DIAGNOSTIC_SCENARIOS,
  type DiagnosticCommonModule,
  type DiagnosticModuleQuestionTemplate,
  type DiagnosticScenarioDefinition,
  detectEmployeeRangeFromText,
  detectIndustryFromText,
  detectItSystemsFromText,
  type ExtractedVolumeInfo,
  extractVolumeFromText,
  KB_VERSION,
  normalizeIndustry,
  SCENARIOS_BY_ID,
  type ScenarioQuestionTemplate,
  TAXONOMY_CATALOG,
  type TaxonomyL1Family,
  type TaxonomyL2Process,
};

export interface PrioritizedDiagnosticQuestion {
  question: DiagnosticQuestion;
  priority: number;
  requiredForSufficiency: boolean;
}

export function getScenarioById(scenarioId: string): DiagnosticScenarioDefinition | undefined {
  return SCENARIOS_BY_ID[scenarioId];
}

export function getCommonModuleById(moduleId: CommonModuleId): DiagnosticCommonModule {
  return COMMON_MODULES_BY_ID[moduleId];
}

export function getQuestionCatalogForScenario(
  scenario: DiagnosticScenarioDefinition,
): PrioritizedDiagnosticQuestion[] {
  const seenSlotKeys = new Set<string>();
  const requiredSlotSet = new Set<string>(scenario.requiredSlots);
  const catalog: PrioritizedDiagnosticQuestion[] = [];

  for (const q of scenario.questions) {
    seenSlotKeys.add(q.slotKey);
    catalog.push({
      question: {
        id: q.id,
        slotKey: q.slotKey,
        phase: q.phase,
        scenarioId: scenario.id,
        moduleId: q.moduleId,
        title: q.title,
        rationale: q.rationale,
        answerFormat: q.answerFormat,
        options: q.options,
        numberConfig: q.numberConfig,
        allowSkip: q.allowSkip,
      },
      priority: q.priority,
      requiredForSufficiency: q.requiredForSufficiency || requiredSlotSet.has(q.slotKey),
    });
  }

  for (const moduleId of scenario.attachedModules) {
    const mod = COMMON_MODULES_BY_ID[moduleId];
    if (!mod) continue;
    for (const q of mod.questions) {
      if (seenSlotKeys.has(q.slotKey)) {
        continue;
      }
      seenSlotKeys.add(q.slotKey);
      const isScenarioRequired = requiredSlotSet.has(q.slotKey);
      catalog.push({
        question: {
          id: q.id,
          slotKey: q.slotKey,
          phase: q.phase,
          scenarioId: scenario.id,
          moduleId: mod.id,
          title: q.title,
          rationale: q.rationale,
          answerFormat: q.answerFormat,
          options: q.options,
          numberConfig: q.numberConfig,
          allowSkip: q.allowSkip,
        },
        priority: isScenarioRequired ? Math.max(q.priority, 62) : q.priority,
        requiredForSufficiency: isScenarioRequired,
      });
    }
  }

  return catalog.sort((a, b) => b.priority - a.priority);
}
