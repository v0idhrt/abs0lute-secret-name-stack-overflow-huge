import { AppError } from '@api/core/errors';
import { llmGateway } from '@api/core/llm';
import type {
  DiagnosticProfileDocument,
  DiscoveredBusinessSystemInput,
} from '@api/modules/business-profile';
import {
  type ActiveScenarioSummary,
  type AiSuitabilityAssessment,
  type BusinessProfile,
  type BusinessSystem,
  type DesiredTimeline,
  type DetectedPainCluster,
  DIAGNOSTIC_FUNCTION_L0_LABELS,
  type DiagnosticBusinessTaskCard,
  type DiagnosticClassification,
  type DiagnosticFact,
  type DiagnosticFactSource,
  type DiagnosticFinalResult,
  type DiagnosticHypothesisConfidence,
  type DiagnosticQuestion,
  type DiagnosticRagRetrieval,
  type DiagnosticSessionStatus,
  type DiagnosticSymptom,
  type EmployeeRange,
  EmployeeRangeSchema,
  type EstimatedBudgetRange,
  type ExpertReviewRecord,
  type ProblemConfirmationProposal,
  type RequestType,
  type RootCauseHypothesis,
  SOLUTION_APPROACH_LABELS,
  type SubmitDiagnosticAnswerRequest,
  type SystemCategory,
  type UpdateDiagnosticConfirmationDraftRequest,
} from '@app/shared';
import type { CustomerDiagnosticState } from './customer-diagnostic';
import {
  DIAGNOSTIC_SCENARIOS,
  type DiagnosticScenarioDefinition,
  detectEmployeeRangeFromText,
  detectIndustryFromText,
  detectItSystemsFromText,
  extractVolumeFromText,
  getQuestionCatalogForScenario,
  getScenarioById,
  KB_VERSION,
  normalizeIndustry,
  TAXONOMY_CATALOG,
} from './knowledge-base';
import { assessAiSuitability, estimateMarketBudgetRange } from './solution-suitability';
import { generateTechnicalSpecification } from './technical-spec';

export type SlotValue = string | string[] | number | boolean | null;

export interface DiagnosticEngineInternalState {
  customerDiagnostic?: CustomerDiagnosticState;
  detectedPains: DetectedPainCluster[];
  focusedPainId: string | null;
  deferredRequestIds: string[];
  focusTurnOffset?: number;
  customerNote?: string | null;
  businessDescription?: string;
  desiredTimeline?: DesiredTimeline;
  definedBudgetRub?: number | null;
  customProblemStatement?: string | null;
  customPrimaryCauses?: string[] | null;
  customExpectedOutcome?: string | null;
  draftConstraints?: string[];
  tzVersion?: number;
  expertReview?: ExpertReviewRecord | null;
  ragRetrieval?: DiagnosticRagRetrieval;
  slotValues: Record<string, SlotValue>;
  skippedSlotKeys: string[];
  weeklyVolume: number | null;
  constraints: string[];
  correctionFeedbackHistory: string[];
  proposalRevision: number;
  askedQuestionIds: string[];
  primaryScenarioId: string;
  discoveredEmployeeRange: EmployeeRange | null;
  discoveredIndustry: string | null;
  discoveredSystems: DiscoveredBusinessSystemInput[];
}

export interface DiagnosticEngineSnapshot {
  kbVersion: string;
  status: DiagnosticSessionStatus;
  sufficiencyScore: number;
  prepopulatedSlotKeys: string[];
  classification: DiagnosticClassification;
  activeScenarios: ActiveScenarioSummary[];
  symptoms: DiagnosticSymptom[];
  facts: DiagnosticFact[];
  hypotheses: RootCauseHypothesis[];
  currentQuestion: DiagnosticQuestion | null;
  problemProposal: ProblemConfirmationProposal | null;
  result: DiagnosticFinalResult | null;
  engineState: DiagnosticEngineInternalState;
}

export interface InitializeDiagnosticInput {
  profile: BusinessProfile;
  systems: BusinessSystem[];
  documents: DiagnosticProfileDocument[];
  requestType: RequestType;
  rawQuery: string;
  websiteUrl: string | null;
  businessDescription?: string;
  focus?: DetectedPainCluster;
  ragRetrieval: DiagnosticRagRetrieval;
}

export interface ProcessAnswerInput {
  current: DiagnosticEngineSnapshot;
  requestType: RequestType;
  rawQuery: string;
  profile: BusinessProfile;
  answer: SubmitDiagnosticAnswerRequest;
  newlyAttachedDocuments: DiagnosticProfileDocument[];
  turnsCount: number;
}

export interface ProcessedAnswerOutput {
  snapshot: DiagnosticEngineSnapshot;
  answerDisplay: string;
  skipped: boolean;
  attachedDocumentIds: string[];
  newlyDiscoveredEmployeeRange: EmployeeRange | null;
  newlyDiscoveredSystems: DiscoveredBusinessSystemInput[];
  newlyDiscoveredIndustry: string | null;
}

export interface ProcessConfirmationInput {
  current: DiagnosticEngineSnapshot;
  requestType: RequestType;
  rawQuery: string;
  profile: BusinessProfile;
  decision: 'confirm' | 'correct';
  correctionNote?: string;
  desiredTimeline?: DesiredTimeline;
  definedBudgetRub?: number | null;
  customerNote?: string;
  turnsCount: number;
}

const IT_OPTION_TO_SYSTEM: Record<string, { name: string; category: SystemCategory }> = {
  '1c_erp': { name: '1С:Предприятие / ERP', category: 'ERP' },
  crm_amo_bitrix: { name: 'CRM (amoCRM / Битрикс24)', category: 'CRM' },
  messengers: { name: 'Мессенджеры (Telegram / WhatsApp)', category: 'communication' },
  email_edo: { name: 'Почта и ЭДО (Диадок / СБИС)', category: 'edo' },
  helpdesk: { name: 'Helpdesk / тикет-система', category: 'helpdesk' },
  telephony: { name: 'IP-телефония', category: 'telephony' },
  excel_sheets: { name: 'Excel / Google Таблицы', category: 'analytics' },
  wms_warehouse: { name: 'WMS / МойСклад', category: 'ERP' },
  custom_other: { name: 'Самописное ПО', category: 'other' },
};

const SYMPTOM_PATTERNS: ReadonlyArray<{ id: string; description: string; keywords: string[] }> = [
  {
    id: 'sym_slow_response',
    description: 'Клиенты долго ждут первого ответа или расчёта',
    keywords: ['долго жд', 'медленн', 'часами', 'задержк', 'просадка sla', 'sla', 'не успева'],
  },
  {
    id: 'sym_lost_leads',
    description: 'Теряются или забываются входящие заявки между каналами',
    keywords: ['теря', 'пропада', 'забыва', 'упуска', 'слив', 'не доходят'],
  },
  {
    id: 'sym_manual_routine_overload',
    description: 'Сотрудники перегружены повторяющейся ручной рутиной и копированием данных',
    keywords: ['вручную', 'ручн', 'копир', 'перенос', 'перегруз', 'рутин', 'завал'],
  },
  {
    id: 'sym_errors_and_discrepancies',
    description: 'Высокий уровень ошибок, расхождений в документах или пересорта',
    keywords: ['ошибк', 'расхожд', 'пересорт', 'штраф', 'путаниц', 'дубл'],
  },
  {
    id: 'sym_low_visibility_qa',
    description:
      'Руководитель не видит реального качества работы команды и причин потерь конверсии',
    keywords: ['нет контрол', 'непрозрач', 'выбороч', 'прослуш', 'конверси', 'скрипт'],
  },
  {
    id: 'sym_slow_knowledge_lookup',
    description: 'Сотрудники тратят много времени на поиск регламентов и отвлекают старших коллег',
    keywords: ['искать', 'не могут найти', 'регламент', 'онбординг', 'новичок', 'база знаний'],
  },
  {
    id: 'sym_document_closing_delays',
    description: 'Задержки сверки первичных документов и закрытия рейсов/сделок',
    keywords: ['сверк', 'накладн', 'ттн', 'закрыт', 'первичк', 'счет', 'счёт'],
  },
];

const CONSTRAINT_PATTERNS: ReadonlyArray<{ label: string; keywords: string[] }> = [
  {
    label: 'Требования 152-ФЗ / локальный контур (on-premise)',
    keywords: ['152-фз', '152 фз', 'персональн', 'локальный контур', 'on-premise', 'on-prem'],
  },
  {
    label: 'Нельзя менять базовую 1С / ERP / CRM',
    keywords: ['нельзя менять 1с', 'оставить 1с', 'без замены erp', 'сохранить текущую crm'],
  },
  {
    label: 'Ограниченный бюджет — нужен быстрый окупаемый пилот',
    keywords: ['бюджет ограничен', 'быстрый пилот', 'минимальный бюджет', 'окупаемост'],
  },
  {
    label: 'Жёсткие сроки запуска (1–2 месяца)',
    keywords: ['срочно', 'за месяц', '1-2 месяца', '1–2 месяца', 'в короткий срок'],
  },
];

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('[mock-llm]')) {
    return null;
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function upsertFact(facts: DiagnosticFact[], incoming: DiagnosticFact): DiagnosticFact[] {
  const next = [...facts];
  const idx = next.findIndex((item) => item.key === incoming.key);
  if (idx !== -1) {
    next[idx] = incoming;
  } else {
    next.push(incoming);
  }
  return next;
}

function addUniqueSymptom(
  symptoms: DiagnosticSymptom[],
  description: string,
  source: DiagnosticFactSource,
  idPrefix: string,
): DiagnosticSymptom[] {
  const normalized = description.trim();
  if (!normalized) return symptoms;
  const lower = normalized.toLowerCase();
  if (symptoms.some((item) => item.description.toLowerCase() === lower)) {
    return symptoms;
  }
  return [
    ...symptoms,
    {
      id: `${idPrefix}_${symptoms.length + 1}`,
      description: normalized,
      source,
    },
  ];
}

function extractSymptomsFromText(
  text: string,
  source: DiagnosticFactSource,
  existing: DiagnosticSymptom[],
): DiagnosticSymptom[] {
  let next = [...existing];
  const lower = text.toLowerCase();
  for (const pattern of SYMPTOM_PATTERNS) {
    if (pattern.keywords.some((kw) => lower.includes(kw))) {
      if (!next.some((s) => s.id === pattern.id || s.description === pattern.description)) {
        next.push({
          id: pattern.id,
          description: pattern.description,
          source,
        });
      }
    }
  }
  if (next.length === 0 && text.trim().length >= 8) {
    next = addUniqueSymptom(
      next,
      `Заявленное проявление: ${text.trim().slice(0, 180)}`,
      source,
      'sym_raw',
    );
  }
  return next;
}

export function extractConstraintsFromText(text: string, existing: string[]): string[] {
  const next = new Set(existing);
  const lower = text.toLowerCase();
  for (const rule of CONSTRAINT_PATTERNS) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      next.add(rule.label);
    }
  }
  return Array.from(next);
}

function detectDataStructureHint(text: string): string | null {
  const lower = text.toLowerCase();
  const hasUnstructured = [
    'скан',
    'ocr',
    'фото накладн',
    'разнородн',
    'неструктур',
    'свободн',
    'записи звонков',
    'аудио',
  ].some((kw) => lower.includes(kw));
  if (hasUnstructured) {
    return 'unstructured_free_text';
  }

  const hasStructuredOnly =
    ['форм', 'таблиц', 'api', 'вебхук', 'xml', 'csv', 'статус заказ'].some((kw) =>
      lower.includes(kw),
    ) && !lower.includes('скан');
  if (hasStructuredOnly) {
    return 'structured_fields';
  }
  return null;
}

export function detectPainClusters(
  requestType: RequestType,
  rawQuery: string,
): DetectedPainCluster[] {
  // Keep lists of tools and document formats together. A bare comma or "и"
  // starts a new clause only when the following words describe a separate issue.
  const fragments = rawQuery.split(
    /[;!?\n]+|\.(?=\s|$)|,?\s+(?:а также|[аи] ещ[её]|плюс|кроме того|вдобавок)(?:,?\s+)|(?:,\s+|\s+и\s+)(?=[^,;.!?\n]{0,38}(?:теря|задерж|вручную|ошиб|пута|долго|проблем|не успева|расходят|пересорт|срыв|перегру))/iu,
  );
  const pains = new Map<string, DetectedPainCluster>();
  for (const part of fragments) {
    const fragment = part.trim();
    if (fragment.length < 5) continue;
    const lower = fragment.toLowerCase().replaceAll('1c', '1с');
    let best: DetectedPainCluster | undefined;
    for (const scenario of DIAGNOSTIC_SCENARIOS) {
      // Tracks describe intent, not separate operational problems.
      if (scenario.id === 'solution_reality_check' || scenario.id === 'growth_and_bottleneck_audit')
        continue;
      const rules = scenario.activationRules;
      const hits = rules.keywords.filter((keyword) => lower.includes(keyword));
      const strong = rules.boostKeywords?.some((keyword) => lower.includes(keyword));
      if (!strong && hits.length < 2) continue;
      const confidence = Math.min(
        0.99,
        (rules.requestTypes.includes(requestType) ? rules.baseWeight : 0.05) +
          hits.length * 0.14 +
          (strong ? 0.3 : 0),
      );
      if (!best || confidence > best.confidence) {
        best = {
          id: `pain_${scenario.id}`,
          title: scenario.title,
          fragment,
          scenarioId: scenario.id,
          businessFunctionL0: scenario.defaultClassification.businessFunctionL0,
          confidence,
        };
      }
    }
    if (best && (pains.get(best.id)?.confidence ?? 0) < best.confidence) pains.set(best.id, best);
  }
  return [...pains.values()].slice(0, 4);
}

function scoreScenarios(
  requestType: RequestType,
  combinedText: string,
  slotValues: Record<string, SlotValue>,
  preferredScenarioId?: string | null,
  focusedScenarioId?: string,
): ActiveScenarioSummary[] {
  const lower = combinedText.toLowerCase();
  const scored: Array<{
    scenario: DiagnosticScenarioDefinition;
    score: number;
    matched: string[];
  }> = [];

  const growthFocus =
    typeof slotValues.growth_focus_area === 'string' ? slotValues.growth_focus_area : null;
  const underlyingPain =
    typeof slotValues.underlying_pain_symptom === 'string'
      ? slotValues.underlying_pain_symptom
      : null;

  for (const scenario of DIAGNOSTIC_SCENARIOS) {
    let rawScore = scenario.activationRules.requestTypes.includes(requestType)
      ? scenario.activationRules.baseWeight
      : 0.05;
    const matchedKeywords: string[] = [];

    for (const kw of scenario.activationRules.keywords) {
      if (lower.includes(kw)) {
        rawScore += 0.14;
        matchedKeywords.push(kw);
      }
    }

    for (const boostKw of scenario.activationRules.boostKeywords ?? []) {
      if (lower.includes(boostKw)) {
        rawScore += 0.12;
      }
    }

    if (requestType === 'knows_solution' && scenario.id === 'solution_reality_check') {
      rawScore += 0.35;
    }
    if (requestType === 'seeks_growth' && scenario.id === 'growth_and_bottleneck_audit') {
      rawScore += 0.3;
    }

    if (growthFocus === 'sales_funnel_speed' && scenario.id === 'lead_intake_and_crm_sync') {
      rawScore += 0.35;
    }
    if (growthFocus === 'support_and_retention' && scenario.id === 'customer_support_overload') {
      rawScore += 0.35;
    }
    if (
      growthFocus === 'backoffice_docs_and_finance' &&
      scenario.id === 'document_and_invoice_reconciliation'
    ) {
      rawScore += 0.35;
    }
    if (growthFocus === 'operations_fulfillment' && scenario.id === 'warehouse_and_dispatch_ops') {
      rawScore += 0.35;
    }

    if (
      underlyingPain === 'manual_copy_between_systems' &&
      scenario.id === 'lead_intake_and_crm_sync'
    ) {
      rawScore += 0.2;
    }
    if (
      underlyingPain === 'unstructured_docs_or_texts' &&
      scenario.id === 'document_and_invoice_reconciliation'
    ) {
      rawScore += 0.2;
    }
    if (underlyingPain === 'slow_customer_replies' && scenario.id === 'customer_support_overload') {
      rawScore += 0.2;
    }

    if (preferredScenarioId && scenario.id === preferredScenarioId) {
      rawScore += 0.18;
    }

    const bounded =
      scenario.id === focusedScenarioId ? 1 : Math.min(0.99, Math.round(rawScore * 100) / 100);
    scored.push({ scenario, score: bounded, matched: matchedKeywords });
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 3).map((item) => ({
    id: item.scenario.id,
    title: item.scenario.title,
    score: item.score,
    matchedReason:
      item.matched.length > 0
        ? `Совпадение по ключевым сигналам: ${item.matched.slice(0, 4).join(', ')}`
        : `Активирован по треку обращения (${requestType})`,
  }));
}

function buildClassification(
  profile: BusinessProfile,
  primaryScenario: DiagnosticScenarioDefinition,
  combinedText: string,
  symptoms: DiagnosticSymptom[],
  slotValues: Record<string, SlotValue>,
  llmIndustryHint?: string | null,
  llmGoalHint?: string | null,
): DiagnosticClassification {
  const industry = normalizeIndustry(
    profile.industry.value ?? llmIndustryHint,
    `${profile.businessDescription.value ?? ''} ${combinedText}`,
  );

  // Refine L1/L2 from taxonomy catalog if a specific process matches more tightly (especially for solution_reality_check or growth_and_bottleneck_audit)
  let businessFunctionL0 = primaryScenario.defaultClassification.businessFunctionL0;
  let processFamilyL1 = primaryScenario.defaultClassification.processFamilyL1;
  let specificProcessL2 = primaryScenario.defaultClassification.specificProcessL2;
  let workType = primaryScenario.defaultClassification.workType;
  let businessObject = primaryScenario.defaultClassification.businessObject;

  const lower = combinedText.toLowerCase();
  if (
    primaryScenario.id === 'solution_reality_check' ||
    primaryScenario.id === 'growth_and_bottleneck_audit'
  ) {
    let bestMatch: {
      l1: (typeof TAXONOMY_CATALOG)[number];
      l2: (typeof TAXONOMY_CATALOG)[number]['processesL2'][number];
      hits: number;
    } | null = null;

    for (const family of TAXONOMY_CATALOG) {
      if (family.businessFunctionL0 === 'cross_functional') continue;
      for (const proc of family.processesL2) {
        const hits =
          family.keywords.filter((kw) => lower.includes(kw)).length +
          proc.keywords.filter((kw) => lower.includes(kw)).length * 2;
        if (hits >= 2 && (!bestMatch || hits > bestMatch.hits)) {
          bestMatch = { l1: family, l2: proc, hits };
        }
      }
    }

    if (bestMatch) {
      businessFunctionL0 = bestMatch.l1.businessFunctionL0;
      processFamilyL1 = bestMatch.l1.label;
      specificProcessL2 = bestMatch.l2.label;
      workType = bestMatch.l2.workType;
      businessObject = bestMatch.l2.businessObject;
    }
  }

  const targetKpi =
    typeof slotValues.target_kpi_goal === 'string' ? slotValues.target_kpi_goal : null;
  const kpiGoalMap: Record<string, string> = {
    reduce_cycle_time: 'Сократить время реакции и цикла обработки операций',
    reduce_manual_errors: 'Устранить потери данных, ручной ввод и ошибки при сверке',
    stabilize_sla_no_hiring: 'Стабилизировать SLA и обработать рост нагрузки без расширения штата',
    increase_conversion_margin: 'Повысить конверсию продаж и управляемость операционной маржи',
  };

  const assumedGoal =
    (targetKpi && kpiGoalMap[targetKpi]) ||
    (llmGoalHint && llmGoalHint.trim().length > 5 ? llmGoalHint.trim() : null) ||
    primaryScenario.defaultClassification.assumedGoal;

  const filledCount = Object.values(slotValues).filter((v) => v !== null && v !== '').length;
  const confidence = Math.min(
    0.96,
    Math.round((0.55 + Math.min(filledCount, 6) * 0.06) * 100) / 100,
  );

  return {
    industry,
    businessFunctionL0,
    processFamilyL1,
    specificProcessL2,
    workType,
    businessObject,
    symptomSummary: symptoms.slice(0, 5).map((s) => s.description),
    assumedGoal,
    confidence,
  };
}

function evaluateHypotheses(
  primaryScenario: DiagnosticScenarioDefinition,
  combinedText: string,
  facts: DiagnosticFact[],
  slotValues: Record<string, SlotValue>,
  correctionNotes: string[],
  isConfirmed: boolean,
): RootCauseHypothesis[] {
  const lower = combinedText.toLowerCase();
  const correctionLower = correctionNotes.join(' ').toLowerCase();
  const hypotheses: RootCauseHypothesis[] = [];

  for (const candidate of primaryScenario.candidateRootCauses) {
    const supportingFacts: string[] = [];
    let score = 0;

    for (const kw of candidate.signalKeywords) {
      if (lower.includes(kw)) {
        score += 1;
      }
    }

    for (const [slotKey, expectedValues] of Object.entries(candidate.supportingSlots)) {
      const actual = slotValues[slotKey];
      if (actual === null || actual === undefined) continue;
      const actualList = Array.isArray(actual) ? actual : [String(actual)];
      if (expectedValues.some((exp) => actualList.includes(exp))) {
        score += 2;
        const matchingFact = facts.find((f) => f.key === slotKey);
        if (matchingFact) {
          supportingFacts.push(`${matchingFact.label}: ${matchingFact.value}`);
        }
      }
    }

    let contradicted = false;
    for (const [slotKey, badValues] of Object.entries(candidate.contradictingSlots ?? {})) {
      const actual = slotValues[slotKey];
      if (actual !== null && actual !== undefined) {
        const actualList = Array.isArray(actual) ? actual : [String(actual)];
        if (badValues.some((bad) => actualList.includes(bad))) {
          contradicted = true;
        }
      }
    }

    // Check if user correction explicitly rejects this cause
    if (
      correctionLower.length > 0 &&
      (correctionLower.includes('не в этом') || correctionLower.includes('проблема не в')) &&
      candidate.signalKeywords.some((kw) => correctionLower.includes(kw))
    ) {
      contradicted = true;
    }

    // Add factual grounding from general facts if keywords match
    for (const fact of facts) {
      if (supportingFacts.length >= 3) break;
      const factText = `${fact.label} ${fact.value}`.toLowerCase();
      if (candidate.signalKeywords.some((kw) => factText.includes(kw))) {
        const entry = `${fact.label}: ${fact.value}`;
        if (!supportingFacts.includes(entry)) {
          supportingFacts.push(entry);
        }
      }
    }

    let confidence: DiagnosticHypothesisConfidence = 'low';
    if (contradicted) {
      confidence = 'rejected';
    } else if (score >= 4) {
      confidence = isConfirmed ? 'confirmed' : 'high';
    } else if (score >= 2) {
      confidence = isConfirmed ? 'confirmed' : 'medium';
    } else {
      confidence = 'low';
    }

    hypotheses.push({
      id: candidate.id,
      scenarioId: primaryScenario.id,
      title: candidate.title,
      description: candidate.description,
      confidence,
      supportingFacts,
      missingVerification:
        confidence === 'high' || confidence === 'confirmed' || confidence === 'rejected'
          ? null
          : candidate.missingVerification,
    });
  }

  // If user added corrections, add a confirmed hypothesis capturing the user's explicit correction
  if (correctionNotes.length > 0) {
    const latestNote = correctionNotes[correctionNotes.length - 1] ?? '';
    hypotheses.unshift({
      id: `rc_user_correction_${correctionNotes.length}`,
      scenarioId: primaryScenario.id,
      title: 'Уточнённая заказчиком корневая причина',
      description: latestNote,
      confidence: isConfirmed ? 'confirmed' : 'high',
      supportingFacts: [`Корректировка заказчика: ${latestNote}`],
      missingVerification: null,
    });
  }

  const confidenceRank: Record<DiagnosticHypothesisConfidence, number> = {
    confirmed: 5,
    high: 4,
    medium: 3,
    low: 2,
    rejected: 1,
  };
  hypotheses.sort((a, b) => confidenceRank[b.confidence] - confidenceRank[a.confidence]);

  return hypotheses;
}

function computeSufficiencyAndNextQuestion(
  primaryScenario: DiagnosticScenarioDefinition,
  state: DiagnosticEngineInternalState,
  turnsCount: number,
): { sufficiencyScore: number; nextQuestion: DiagnosticQuestion | null; isSufficient: boolean } {
  if (
    state.slotValues.underlying_pain_symptom === 'no_clear_pain_exploration' ||
    (turnsCount >= 1 &&
      state.weeklyVolume !== null &&
      state.weeklyVolume < 15 &&
      state.slotValues.document_format_type !== 'unstructured_scans_pdf')
  ) {
    return { sufficiencyScore: 1, nextQuestion: null, isSufficient: true };
  }

  const coveredSlotKeys = new Set<string>([
    ...Object.entries(state.slotValues)
      .filter(([, val]) => val !== null && val !== '' && (!Array.isArray(val) || val.length > 0))
      .map(([key]) => key),
    ...state.skippedSlotKeys,
  ]);

  const totalRequired = Math.max(1, primaryScenario.requiredSlots.length);
  const coveredRequiredCount = primaryScenario.requiredSlots.filter((key) =>
    coveredSlotKeys.has(key),
  ).length;

  // Stable sort keeps the catalog priority within each phase.
  const catalog = getQuestionCatalogForScenario(primaryScenario).sort(
    (a, b) => Number(b.question.phase === 'knockout') - Number(a.question.phase === 'knockout'),
  );
  const askedSet = new Set(state.askedQuestionIds);

  const unansweredRequired = catalog.filter(
    (entry) =>
      entry.requiredForSufficiency &&
      !coveredSlotKeys.has(entry.question.slotKey) &&
      !askedSet.has(entry.question.id),
  );

  const unansweredOptional = catalog.filter(
    (entry) =>
      !entry.requiredForSufficiency &&
      !coveredSlotKeys.has(entry.question.slotKey) &&
      !askedSet.has(entry.question.id),
  );

  const rawRatio =
    coveredRequiredCount / primaryScenario.sufficiencyCriteria.minRequiredSlotsCovered;
  const sufficiencyScore = Math.min(
    1,
    Math.round(Math.min(rawRatio, coveredRequiredCount / totalRequired + 0.15) * 100) / 100,
  );

  const reachedSlotThreshold =
    coveredRequiredCount >= primaryScenario.sufficiencyCriteria.minRequiredSlotsCovered;
  const reachedTurnCap = turnsCount >= primaryScenario.sufficiencyCriteria.maxTurns;

  if (reachedSlotThreshold || reachedTurnCap || unansweredRequired.length === 0) {
    // Ask at most 1 remaining high-value question if we haven't had any user answers yet and an unanswered question exists
    if (turnsCount === 0 && unansweredRequired.length > 0 && unansweredRequired[0]) {
      return {
        sufficiencyScore: Math.min(0.85, sufficiencyScore),
        nextQuestion: unansweredRequired[0].question,
        isSufficient: false,
      };
    }

    if (
      !reachedSlotThreshold &&
      !reachedTurnCap &&
      unansweredOptional.length > 0 &&
      unansweredOptional[0]
    ) {
      return {
        sufficiencyScore: Math.min(0.88, sufficiencyScore),
        nextQuestion: unansweredOptional[0].question,
        isSufficient: false,
      };
    }

    return {
      sufficiencyScore: Math.max(0.85, sufficiencyScore),
      nextQuestion: null,
      isSufficient: true,
    };
  }

  return {
    sufficiencyScore: Math.min(0.84, sufficiencyScore),
    nextQuestion: unansweredRequired[0]?.question ?? null,
    isSufficient: false,
  };
}

function buildBusinessConsequences(
  classification: DiagnosticClassification,
  weeklyVolume: number | null,
  symptoms: DiagnosticSymptom[],
): string[] {
  const consequences: string[] = [];

  if (classification.businessFunctionL0 === 'sales_and_marketing') {
    consequences.push(
      'Прямые потери выручки и конверсии из-за задержки ответа клиентам и упущенных обращений',
    );
    consequences.push(
      'Неэффективная трата времени менеджеров продаж на ручную фиксацию вместо сделок',
    );
  } else if (classification.businessFunctionL0 === 'customer_support') {
    consequences.push('Снижение лояльности клиентов и риск оттока при регулярном нарушении SLA');
    consequences.push('Вынужденный рост ФОТ на расширение первой линии при росте потока обращений');
  } else if (classification.businessFunctionL0 === 'finance_and_documents') {
    consequences.push(
      'Задержки закрытия актов, оплат и кассовые разрывы из-за медленной сверки первички',
    );
    consequences.push(
      'Финансовые и налоговые риски из-за человеческих ошибок при ручном вводе в 1С/ERP',
    );
  } else if (classification.businessFunctionL0 === 'operations_and_logistics') {
    consequences.push('Простои, пересорт, срывы сроков отгрузки и замороженный оборотный капитал');
  } else if (classification.businessFunctionL0 === 'hr_and_knowledge') {
    consequences.push(
      'Затянутый выход новых сотрудников на плановую эффективность и отвлечение ключевых экспертов',
    );
  } else {
    consequences.push(
      'Скрытые потери маржи и пропускной способности на ручных стыках между отделами',
    );
  }

  if (weeklyVolume !== null) {
    consequences.push(
      `При текущем объёме (~${weeklyVolume} операций в неделю) ручные задержки масштабируются линейно с ростом бизнеса`,
    );
  }

  if (consequences.length < 2 && symptoms[0]) {
    consequences.push(
      `Накопление операционных издержек вследствие симптома: ${symptoms[0].description}`,
    );
  }

  return consequences;
}

type DiagnosticQuery = { requestType: RequestType; rawQuery: string };

function evaluateSolution(
  query: DiagnosticQuery,
  classification: DiagnosticClassification,
  symptoms: DiagnosticSymptom[],
  facts: DiagnosticFact[],
  hypotheses: RootCauseHypothesis[],
  state: DiagnosticEngineInternalState,
) {
  return assessAiSuitability({
    requestType: query.requestType,
    rawQuery: query.rawQuery,
    primaryScenarioId: state.primaryScenarioId,
    classification,
    symptoms,
    facts,
    hypotheses,
    slotValues: state.slotValues,
    weeklyVolume: state.weeklyVolume,
    constraints: state.constraints,
  });
}

function estimateDiagnosticBudget(
  assessment: AiSuitabilityAssessment,
  state: DiagnosticEngineInternalState,
) {
  const systems = state.slotValues.current_it_systems;
  const scale = EmployeeRangeSchema.safeParse(state.slotValues.scale_employee_range);
  return estimateMarketBudgetRange({
    approach: assessment.recommendedApproach,
    complexity: assessment.estimatedComplexity,
    employeeRange: scale.success ? scale.data : state.discoveredEmployeeRange,
    systemsCount: Array.isArray(systems) ? systems.length : state.discoveredSystems.length,
    hasOnPremConstraint: state.constraints.some((value) =>
      /152[- ]?фз|on[-_]?prem|локальн/i.test(value),
    ),
  });
}

function buildProblemProposal(
  query: DiagnosticQuery,
  classification: DiagnosticClassification,
  symptoms: DiagnosticSymptom[],
  facts: DiagnosticFact[],
  hypotheses: RootCauseHypothesis[],
  state: DiagnosticEngineInternalState,
  revision: number,
): ProblemConfirmationProposal {
  const assessment = evaluateSolution(query, classification, symptoms, facts, hypotheses, state);
  const activeHypotheses = hypotheses.filter((h) => h.confidence !== 'rejected');
  const leadHypothesis = activeHypotheses[0];
  const l0Label = DIAGNOSTIC_FUNCTION_L0_LABELS[classification.businessFunctionL0];

  const latestCorrection =
    state.correctionFeedbackHistory.length > 0
      ? state.correctionFeedbackHistory[state.correctionFeedbackHistory.length - 1]
      : null;

  const problemTitle = latestCorrection
    ? `${classification.processFamilyL1} (уточнено заказчиком)`
    : `${classification.processFamilyL1}: ${leadHypothesis?.title ?? classification.specificProcessL2}`;

  const problemStatement = latestCorrection
    ? `В процессе «${classification.specificProcessL2}» ключевая проблема с учётом вашего уточнения («${latestCorrection}») связана с тем, что ${leadHypothesis?.description ?? 'текущий контур обработки не обеспечивает требуемую скорость и точность.'}`
    : `В контуре «${l0Label}» (${classification.specificProcessL2}) наблюдаемые симптомы вызваны корневой причиной: ${leadHypothesis?.description ?? 'разрывами в текущем процессе и ручной обработкой данных.'}`;

  return {
    revision,
    problemTitle,
    problemStatement: state.customProblemStatement ?? problemStatement,
    proposedSolution: assessment.recommendedApproach,
    approachRationale: assessment.rationale,
    isAiNeeded: assessment.isAiNeeded,
    aiSuitabilityVerdict: assessment.aiSuitabilityVerdict,
    estimatedBudgetRange: estimateDiagnosticBudget(assessment, state),
    desiredTimeline: state.desiredTimeline ?? '1_2_months',
    definedBudgetRub: state.definedBudgetRub ?? null,
    affectedProcesses: [
      `L0: ${l0Label}`,
      `L1: ${classification.processFamilyL1}`,
      `L2: ${classification.specificProcessL2}`,
    ],
    separatedSymptoms:
      symptoms.length > 0
        ? symptoms.map((s) => s.description)
        : ['Зафиксирована операционная задержка или перегрузка команды в целевом процессе'],
    verifiedFacts:
      facts.length > 0
        ? facts.map((f) => `${f.label}: ${f.value}`)
        : ['Контекст собран из первичного описания обращения'],
    primaryCauses:
      state.customPrimaryCauses?.map((title) => ({
        title,
        confidence: 'confirmed' as const,
        evidence: 'Указано заказчиком',
      })) ??
      activeHypotheses.slice(0, 3).map((h) => ({
        title: h.title,
        confidence: h.confidence,
        evidence:
          h.supportingFacts.length > 0
            ? h.supportingFacts.join('; ')
            : 'Требуется финальное подтверждение заказчиком',
      })),
    businessConsequences: buildBusinessConsequences(classification, state.weeklyVolume, symptoms),
    expectedOutcome: state.customExpectedOutcome ?? classification.assumedGoal,
    correctionFeedbackHistory: [...state.correctionFeedbackHistory],
  };
}

async function runContextLlmAnalysis(input: {
  requestType: RequestType;
  rawQuery: string;
  companyName: string;
  industryHint: string | null;
  documentExcerpts: string;
  latestNote?: string;
}): Promise<{
  industry?: string;
  assumedGoal?: string;
  preferredScenarioId?: string;
  symptomAdditions?: string[];
}> {
  try {
    const response = await llmGateway.complete({
      operation: 'diagnostic.analyze_context',
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'Ты аналитик B2B-диагностики. Разделяй симптомы и факты. Верни строго JSON: {"industry":"...","assumedGoal":"...","preferredScenarioId":"...","symptomAdditions":["..."]}. Допустимые scenarioId: lead_intake_and_crm_sync, customer_support_overload, document_and_invoice_reconciliation, sales_and_call_quality_control, warehouse_and_dispatch_ops, knowledge_and_onboarding_assistant, solution_reality_check, growth_and_bottleneck_audit.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            companyName: input.companyName,
            industryHint: input.industryHint,
            requestType: input.requestType,
            rawQuery: input.rawQuery,
            latestNote: input.latestNote ?? null,
            documentExcerpts: input.documentExcerpts.slice(0, 1800),
          }),
        },
      ],
    });

    const parsed = extractJsonObject(response.content);
    if (!parsed) {
      return {};
    }

    const preferredScenarioId =
      typeof parsed.preferredScenarioId === 'string' && getScenarioById(parsed.preferredScenarioId)
        ? parsed.preferredScenarioId
        : undefined;

    return {
      industry: typeof parsed.industry === 'string' ? parsed.industry.trim() : undefined,
      assumedGoal: typeof parsed.assumedGoal === 'string' ? parsed.assumedGoal.trim() : undefined,
      preferredScenarioId,
      symptomAdditions: Array.isArray(parsed.symptomAdditions)
        ? parsed.symptomAdditions
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 4)
            .slice(0, 3)
        : undefined,
    };
  } catch {
    return {};
  }
}

async function runTaskCardSynthesisLlm(input: {
  taskCard: DiagnosticBusinessTaskCard;
  aiAssessment: AiSuitabilityAssessment;
}): Promise<{
  confirmedProblem?: string;
  desiredOutcome?: string;
  rationale?: string;
  suggestedNextStep?: string;
}> {
  try {
    const response = await llmGateway.complete({
      operation: 'diagnostic.synthesize_task_card',
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            'Ты старший бизнес-аналитик. Уточни формулировки на языке издержек и рисков без изменения класса решения. Верни JSON: {"confirmedProblem":"...","desiredOutcome":"...","rationale":"...","suggestedNextStep":"..."}.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            confirmedProblem: input.taskCard.confirmedProblem,
            affectedProcesses: input.taskCard.affectedProcesses,
            facts: input.taskCard.identifiedFacts.slice(0, 8),
            recommendedApproach: input.aiAssessment.recommendedApproach,
            isAiNeeded: input.aiAssessment.isAiNeeded,
          }),
        },
      ],
    });

    const parsed = extractJsonObject(response.content);
    if (!parsed) {
      return {};
    }

    return {
      confirmedProblem:
        typeof parsed.confirmedProblem === 'string' && parsed.confirmedProblem.trim().length > 10
          ? parsed.confirmedProblem.trim()
          : undefined,
      desiredOutcome:
        typeof parsed.desiredOutcome === 'string' && parsed.desiredOutcome.trim().length > 10
          ? parsed.desiredOutcome.trim()
          : undefined,
      rationale:
        typeof parsed.rationale === 'string' && parsed.rationale.trim().length > 15
          ? parsed.rationale.trim()
          : undefined,
      suggestedNextStep:
        typeof parsed.suggestedNextStep === 'string' && parsed.suggestedNextStep.trim().length > 10
          ? parsed.suggestedNextStep.trim()
          : undefined,
    };
  } catch {
    return {};
  }
}

export async function initializeDiagnosticSession(
  input: InitializeDiagnosticInput,
): Promise<DiagnosticEngineSnapshot> {
  const slotValues: Record<string, SlotValue> = {};
  const prepopulatedSlotKeys: string[] = [];
  let facts: DiagnosticFact[] = [];
  let symptoms: DiagnosticSymptom[] = [];
  let weeklyVolume: number | null = null;
  let constraints: string[] = [];
  let discoveredEmployeeRange: EmployeeRange | null = null;
  const discoveredSystems: DiscoveredBusinessSystemInput[] = [];

  const markPrepopulated = (slotKey: string, value: SlotValue) => {
    slotValues[slotKey] = value;
    if (!prepopulatedSlotKeys.includes(slotKey)) {
      prepopulatedSlotKeys.push(slotKey);
    }
  };

  // 1. Hydrate from BusinessProfile (zero redundant questions!)
  if (input.profile.industry.value) {
    markPrepopulated('business_industry', input.profile.industry.value);
    facts = upsertFact(facts, {
      key: 'business_industry',
      label: 'Отрасль компании',
      value: input.profile.industry.value,
      source: 'business_profile',
      confirmedByUser: input.profile.industry.status !== 'unconfirmed',
    });
  }

  if (input.profile.businessModel.value) {
    markPrepopulated('business_model', input.profile.businessModel.value);
    facts = upsertFact(facts, {
      key: 'business_model',
      label: 'Бизнес-модель',
      value: input.profile.businessModel.value,
      source: 'business_profile',
      confirmedByUser: input.profile.businessModel.status !== 'unconfirmed',
    });
  }

  if (input.profile.employeeRange) {
    markPrepopulated('scale_employee_range', input.profile.employeeRange);
    facts = upsertFact(facts, {
      key: 'scale_employee_range',
      label: 'Масштаб штата',
      value: `${input.profile.employeeRange} сотрудников`,
      source: 'business_profile',
      confirmedByUser: true,
    });
  }

  if (input.profile.locationsCount !== null) {
    facts = upsertFact(facts, {
      key: 'locations_count',
      label: 'Количество точек / филиалов',
      value: String(input.profile.locationsCount),
      source: 'business_profile',
      confirmedByUser: true,
    });
  }

  // 2. Hydrate from BusinessSystem[]
  if (input.systems.length > 0) {
    const names = input.systems.map((sys) => `${sys.name} (${sys.category})`);
    markPrepopulated(
      'current_it_systems',
      input.systems.map((sys) => sys.name),
    );
    facts = upsertFact(facts, {
      key: 'current_it_systems',
      label: 'Текущие ИТ-системы',
      value: names.join(', '),
      source: 'business_profile',
      confirmedByUser: true,
    });
  }

  // 3. Hydrate from Website URL reference
  if (input.websiteUrl) {
    facts = upsertFact(facts, {
      key: 'website_reference',
      label: 'Сайт / раздел компании',
      value: input.websiteUrl,
      source: 'website',
      confirmedByUser: true,
    });
  }

  // 4. Hydrate from attached S3 documents (extractedText)
  const docTexts: string[] = [];
  if (input.documents.length > 0) {
    markPrepopulated(
      'supporting_spec_upload',
      input.documents.map((d) => d.id),
    );

    for (const doc of input.documents) {
      facts = upsertFact(facts, {
        key: `document_${doc.id.slice(0, 8)}`,
        label: `Приложенный документ (${doc.kind})`,
        value: `${doc.originalName}${doc.extractedCharCount > 0 ? ` — извлечено ${doc.extractedCharCount} симв.` : ''}`,
        source: 'document',
        confirmedByUser: true,
      });

      if (doc.extractedText && doc.extractedText.trim().length > 0) {
        docTexts.push(doc.extractedText.trim());
      }
    }
  }

  const combinedDocText = docTexts.join('\n').slice(0, 8000);
  const description = [
    ...new Set(
      [input.businessDescription?.trim(), input.profile.businessDescription.value].filter(Boolean),
    ),
  ].join('\n');
  const descriptionConfirmed =
    Boolean(input.businessDescription?.trim()) ||
    input.profile.businessDescription.status !== 'unconfirmed';
  if (description) {
    facts = upsertFact(facts, {
      key: 'business_description',
      label: 'Описание бизнеса',
      value: description,
      source: 'business_profile',
      confirmedByUser: descriptionConfirmed,
    });
  }

  // Prefer the attached specification and the current request for process metrics.
  // Structured profile values take precedence over inferences from free text.
  const sources = [
    { text: combinedDocText, source: 'document', confirmedByUser: false },
    { text: input.rawQuery, source: 'initial_query', confirmedByUser: true },
    { text: description, source: 'business_profile', confirmedByUser: descriptionConfirmed },
  ] as const;
  const systems = new Map(input.systems.map((system) => [system.name.toLowerCase(), system.name]));
  for (const { text, source, confirmedByUser } of sources) {
    if (!text) continue;
    const addFact = (key: string, label: string, value: string) => {
      facts = upsertFact(facts, { key, label, value, source, confirmedByUser });
    };
    symptoms = extractSymptomsFromText(text, source, symptoms);
    const nextConstraints = extractConstraintsFromText(text, constraints);
    if (nextConstraints.length > constraints.length) {
      constraints = nextConstraints;
      markPrepopulated('implementation_constraints', constraints);
      addFact('implementation_constraints', 'Ограничения', constraints.join('; '));
    }
    const previousSize = systems.size;
    for (const system of detectItSystemsFromText(text)) {
      const key = system.name.toLowerCase();
      if (systems.has(key)) continue;
      systems.set(key, system.name);
      discoveredSystems.push({ ...system, usageStatus: 'active' });
    }
    if (systems.size > previousSize) {
      const names = [...systems.values()];
      markPrepopulated('current_it_systems', names);
      addFact('current_it_systems', 'Текущие ИТ-системы', names.join(', '));
    }
    const scale = detectEmployeeRangeFromText(text);
    if (scale && !slotValues.scale_employee_range) {
      discoveredEmployeeRange = scale;
      markPrepopulated('scale_employee_range', scale);
      addFact('scale_employee_range', 'Масштаб штата', `${scale} сотрудников`);
    }
    const volume = extractVolumeFromText(text);
    if (volume && weeklyVolume === null) {
      weeklyVolume = volume.weeklyEstimate;
      markPrepopulated('process_volume', weeklyVolume);
      addFact('process_volume', 'Объём операций', volume.displayText);
    }
    const structure = detectDataStructureHint(text);
    if (structure && !slotValues.input_data_structure)
      markPrepopulated('input_data_structure', structure);
    const pain = /вручную.{0,20}(перенос|копир)/i.test(text)
      ? 'manual_copy_between_systems'
      : /долго жд.{0,20}ответ/i.test(text)
        ? 'slow_customer_replies'
        : structure === 'unstructured_free_text' && /долго|ошибк|вручную/i.test(text)
          ? 'unstructured_docs_or_texts'
          : null;
    if (pain && !slotValues.underlying_pain_symptom)
      markPrepopulated('underlying_pain_symptom', pain);
  }

  // 6. Hybrid LLM + deterministic classification
  const combinedText = [
    input.rawQuery,
    input.profile.industry.value ?? '',
    description,
    input.profile.activities.value.join(', '),
    combinedDocText,
  ].join('\n');

  const llmAnalysis = await runContextLlmAnalysis({
    requestType: input.requestType,
    rawQuery: input.rawQuery,
    companyName: input.profile.companyName,
    industryHint: input.profile.industry.value,
    documentExcerpts: combinedDocText,
    latestNote: description || undefined,
  });

  for (const extraSym of llmAnalysis.symptomAdditions ?? []) {
    symptoms = addUniqueSymptom(symptoms, extraSym, 'initial_query', 'sym_llm');
  }

  const detectedPains = detectPainClusters(input.requestType, input.rawQuery);
  const useUniversalProcess =
    input.requestType === 'knows_problem' &&
    !detectedPains.length &&
    (input.ragRetrieval.coverage === 'none' ||
      input.ragRetrieval.matches[0]?.id.startsWith('expert-'));
  const activeScenarios = scoreScenarios(
    input.requestType,
    combinedText,
    slotValues,
    llmAnalysis.preferredScenarioId,
    input.focus?.scenarioId ?? (useUniversalProcess ? 'universal_process' : undefined),
  );
  const primaryScenarioId = activeScenarios[0]?.id ?? 'lead_intake_and_crm_sync';
  const primaryScenario = getScenarioById(primaryScenarioId) ?? DIAGNOSTIC_SCENARIOS[0];
  if (!primaryScenario) {
    throw new Error('Diagnostic KB has no scenarios configured');
  }

  const classification = buildClassification(
    input.profile,
    primaryScenario,
    combinedText,
    symptoms,
    slotValues,
    llmAnalysis.industry,
    llmAnalysis.assumedGoal,
  );

  const discoveredIndustry =
    !input.profile.industry.value || input.profile.industry.status === 'unconfirmed'
      ? (detectIndustryFromText(combinedText) ?? llmAnalysis.industry ?? null)
      : null;

  if (discoveredIndustry && !slotValues.business_industry) {
    markPrepopulated('business_industry', discoveredIndustry);
    facts = upsertFact(facts, {
      key: 'business_industry',
      label: 'Отрасль компании',
      value: discoveredIndustry,
      source: 'business_profile',
      confirmedByUser: false,
    });
  }

  const hypotheses = evaluateHypotheses(
    primaryScenario,
    combinedText,
    facts,
    slotValues,
    [],
    false,
  );

  const engineState: DiagnosticEngineInternalState = {
    detectedPains,
    businessDescription: description,
    ragRetrieval: input.ragRetrieval,
    focusedPainId: input.focus?.id ?? null,
    deferredRequestIds: [],
    slotValues,
    skippedSlotKeys: [],
    weeklyVolume,
    constraints,
    correctionFeedbackHistory: [],
    proposalRevision: 0,
    askedQuestionIds: [],
    primaryScenarioId: primaryScenario.id,
    discoveredEmployeeRange,
    discoveredIndustry,
    discoveredSystems,
  };

  const { sufficiencyScore, nextQuestion, isSufficient } = computeSufficiencyAndNextQuestion(
    primaryScenario,
    engineState,
    0,
  );

  if (isSufficient || !nextQuestion) {
    engineState.proposalRevision = 1;
    const problemProposal = buildProblemProposal(
      input,
      classification,
      symptoms,
      facts,
      hypotheses,
      engineState,
      1,
    );
    return {
      kbVersion: KB_VERSION,
      status: 'awaiting_confirmation',
      sufficiencyScore,
      prepopulatedSlotKeys,
      classification,
      activeScenarios,
      symptoms,
      facts,
      hypotheses,
      currentQuestion: null,
      problemProposal,
      result: null,
      engineState,
    };
  }

  return {
    kbVersion: KB_VERSION,
    status: 'questioning',
    sufficiencyScore,
    prepopulatedSlotKeys,
    classification,
    activeScenarios,
    symptoms,
    facts,
    hypotheses,
    currentQuestion: nextQuestion,
    problemProposal: null,
    result: null,
    engineState,
  };
}

export async function processDiagnosticAnswer(
  input: ProcessAnswerInput,
): Promise<ProcessedAnswerOutput> {
  if (input.current.status !== 'questioning') {
    throw new AppError(
      'INVALID_SESSION_STATE',
      'Сессия сейчас не ожидает ответа на вопрос (возможно, требуется подтверждение проблемы или диагностика уже завершена).',
      409,
    );
  }

  const question = input.current.currentQuestion;
  if (!question || question.id !== input.answer.questionId) {
    throw new AppError(
      'QUESTION_MISMATCH',
      'Переданный questionId не совпадает с текущим активным вопросом сессии.',
      400,
    );
  }

  if (input.answer.answerFormat !== question.answerFormat) {
    throw new AppError(
      'ANSWER_FORMAT_MISMATCH',
      `Ожидается формат ответа "${question.answerFormat}", получен "${input.answer.answerFormat}".`,
      400,
    );
  }

  const state: DiagnosticEngineInternalState = structuredClone(input.current.engineState);
  let facts = structuredClone(input.current.facts);
  let symptoms = structuredClone(input.current.symptoms);
  const skipped = Boolean(input.answer.skipped);

  let answerDisplay = '';
  let newlyDiscoveredEmployeeRange: EmployeeRange | null = null;
  const newlyDiscoveredSystems: DiscoveredBusinessSystemInput[] = [];
  let newlyDiscoveredIndustry: string | null = null;
  const attachedDocumentIds: string[] = [];

  if (skipped) {
    if (!question.allowSkip) {
      throw new AppError(
        'QUESTION_NOT_SKIPPABLE',
        'Этот вопрос обязателен для точной диагностики и не может быть пропущен.',
        400,
      );
    }
    answerDisplay = 'Пропущено пользователем';
    if (!state.skippedSlotKeys.includes(question.slotKey)) {
      state.skippedSlotKeys.push(question.slotKey);
    }
  } else {
    switch (question.answerFormat) {
      case 'free_text': {
        const text = input.answer.textValue?.trim() ?? '';
        if (text.length === 0) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Для текстового вопроса требуется непустой textValue.',
            400,
          );
        }
        answerDisplay = text;
        state.slotValues[question.slotKey] = text;
        facts = upsertFact(facts, {
          key: question.slotKey,
          label: question.title.slice(0, 72),
          value: text,
          source: 'answer',
          confirmedByUser: true,
        });
        symptoms = extractSymptomsFromText(text, 'answer', symptoms);
        state.constraints = extractConstraintsFromText(text, state.constraints);
        const textSystems = detectItSystemsFromText(text);
        for (const sys of textSystems) {
          newlyDiscoveredSystems.push({
            name: sys.name,
            category: sys.category,
            usageStatus: 'active',
            purpose: sys.purpose,
          });
        }
        break;
      }

      case 'single_choice': {
        const selected = input.answer.selectedOptionIds ?? [];
        if (selected.length !== 1) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Для вопроса с одиночным выбором требуется ровно один элемент в selectedOptionIds.',
            400,
          );
        }
        const chosenId = selected[0] ?? '';
        const option = question.options.find((opt) => opt.id === chosenId);
        if (!option) {
          throw new AppError('VALIDATION_ERROR', `Недопустимый вариант ответа: ${chosenId}`, 400);
        }
        answerDisplay = option.label;
        state.slotValues[question.slotKey] = option.id;
        facts = upsertFact(facts, {
          key: question.slotKey,
          label:
            question.slotKey === 'scale_employee_range'
              ? 'Масштаб штата'
              : question.slotKey === 'input_data_structure'
                ? 'Структура входных данных'
                : question.slotKey === 'document_format_type'
                  ? 'Формат входящих документов'
                  : question.slotKey === 'target_kpi_goal'
                    ? 'Целевой KPI'
                    : question.title.slice(0, 72),
          value: option.label,
          source: 'answer',
          confirmedByUser: true,
        });

        if (question.slotKey === 'scale_employee_range') {
          const parsedRange = EmployeeRangeSchema.safeParse(option.id);
          if (parsedRange.success) {
            newlyDiscoveredEmployeeRange = parsedRange.data;
            state.discoveredEmployeeRange = parsedRange.data;
          }
        }
        break;
      }

      case 'multi_choice': {
        const selected = Array.from(new Set(input.answer.selectedOptionIds ?? []));
        if (selected.length === 0) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Для вопроса с множественным выбором выберите хотя бы один вариант.',
            400,
          );
        }
        const matchedOptions = selected.map((id) => {
          const found = question.options.find((opt) => opt.id === id);
          if (!found) {
            throw new AppError('VALIDATION_ERROR', `Недопустимый вариант ответа: ${id}`, 400);
          }
          return found;
        });

        answerDisplay = matchedOptions.map((o) => o.label).join(', ');
        state.slotValues[question.slotKey] = matchedOptions.map((o) => o.id);
        facts = upsertFact(facts, {
          key: question.slotKey,
          label:
            question.slotKey === 'current_it_systems'
              ? 'Используемые ИТ-системы'
              : question.slotKey === 'implementation_constraints'
                ? 'Ограничения внедрения'
                : question.title.slice(0, 72),
          value: answerDisplay,
          source: 'answer',
          confirmedByUser: true,
        });

        if (question.slotKey === 'current_it_systems') {
          for (const opt of matchedOptions) {
            const mapped = IT_OPTION_TO_SYSTEM[opt.id];
            if (mapped) {
              newlyDiscoveredSystems.push({
                name: mapped.name,
                category: mapped.category,
                usageStatus: 'active',
                purpose: 'Указано заказчиком в диагностике',
              });
            }
          }
        }

        if (question.slotKey === 'implementation_constraints') {
          const filtered = matchedOptions
            .filter((o) => o.id !== 'no_strict_constraints')
            .map((o) => o.label);
          state.constraints = Array.from(new Set([...state.constraints, ...filtered]));
        }
        break;
      }

      case 'number_or_range': {
        const { numberValue, rangeMin, rangeMax } = input.answer;
        const unit = question.numberConfig?.unit ?? 'ед.';
        let numericEstimate: number;

        if (numberValue !== undefined) {
          if (!Number.isFinite(numberValue) || numberValue < 0) {
            throw new AppError(
              'VALIDATION_ERROR',
              'Числовое значение должно быть неотрицательным.',
              400,
            );
          }
          numericEstimate = Math.round(numberValue);
          answerDisplay = `${numericEstimate} ${unit}`;
        } else if (rangeMin !== undefined && rangeMax !== undefined) {
          if (
            !Number.isFinite(rangeMin) ||
            !Number.isFinite(rangeMax) ||
            rangeMin < 0 ||
            rangeMax < rangeMin
          ) {
            throw new AppError(
              'VALIDATION_ERROR',
              'Диапазон rangeMin–rangeMax должен быть корректным (rangeMax >= rangeMin >= 0).',
              400,
            );
          }
          numericEstimate = Math.round((rangeMin + rangeMax) / 2);
          answerDisplay = `${rangeMin}–${rangeMax} ${unit}`;
        } else {
          throw new AppError(
            'VALIDATION_ERROR',
            'Укажите numberValue либо пару rangeMin и rangeMax.',
            400,
          );
        }

        state.slotValues[question.slotKey] = numericEstimate;
        if (question.slotKey === 'process_volume') {
          state.weeklyVolume = numericEstimate;
        }
        facts = upsertFact(facts, {
          key: question.slotKey,
          label:
            question.slotKey === 'process_volume' ? 'Объём операций' : question.title.slice(0, 72),
          value: answerDisplay,
          source: 'answer',
          confirmedByUser: true,
        });
        break;
      }

      case 'yes_no_unknown': {
        const yn = input.answer.yesNoValue;
        if (!yn) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Для вопроса yes_no_unknown требуется поле yesNoValue (yes | no | unknown).',
            400,
          );
        }
        const ynLabel = yn === 'yes' ? 'Да' : yn === 'no' ? 'Нет' : 'Не знаю';
        answerDisplay = ynLabel;
        state.slotValues[question.slotKey] = yn;
        facts = upsertFact(facts, {
          key: question.slotKey,
          label:
            question.slotKey === 'system_integration_gap'
              ? 'Ручной перенос данных между системами'
              : question.slotKey === 'qa_checklist_exists'
                ? 'Наличие утверждённого чек-листа оценки'
                : question.slotKey === 'kb_docs_up_to_date'
                  ? 'Актуальность внутренних регламентов'
                  : question.title.slice(0, 72),
          value: ynLabel,
          source: 'answer',
          confirmedByUser: true,
        });
        break;
      }

      case 'file_upload': {
        const docs = input.newlyAttachedDocuments;
        const textNote = input.answer.textValue?.trim() ?? '';
        if (docs.length === 0 && textNote.length === 0) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Прикрепите хотя бы один документ (documentIds), добавьте пояснение (textValue) или пропустите шаг (skipped: true).',
            400,
          );
        }

        if (docs.length > 0) {
          for (const doc of docs) {
            attachedDocumentIds.push(doc.id);
            facts = upsertFact(facts, {
              key: `document_${doc.id.slice(0, 8)}`,
              label: `Загруженный документ (${doc.kind})`,
              value: `${doc.originalName}${doc.extractedCharCount > 0 ? ` — ${doc.extractedCharCount} симв.` : ''}`,
              source: 'document',
              confirmedByUser: true,
            });

            if (doc.extractedText) {
              symptoms = extractSymptomsFromText(doc.extractedText, 'document', symptoms);
              state.constraints = extractConstraintsFromText(doc.extractedText, state.constraints);
              for (const sys of detectItSystemsFromText(doc.extractedText)) {
                newlyDiscoveredSystems.push({
                  name: sys.name,
                  category: sys.category,
                  usageStatus: 'active',
                  purpose: sys.purpose,
                });
              }
            }
          }
          answerDisplay = `Прикреплены документы: ${docs.map((d) => d.originalName).join(', ')}`;
          state.slotValues[question.slotKey] = docs.map((d) => d.id);
        } else {
          answerDisplay = textNote;
          state.slotValues[question.slotKey] = textNote;
          facts = upsertFact(facts, {
            key: question.slotKey,
            label: 'Дополнительное пояснение по ТЗ / регламенту',
            value: textNote,
            source: 'answer',
            confirmedByUser: true,
          });
        }
        break;
      }
    }
  }

  if (!state.askedQuestionIds.includes(question.id)) {
    state.askedQuestionIds.push(question.id);
  }

  for (const sys of newlyDiscoveredSystems) {
    if (!state.discoveredSystems.some((s) => s.name.toLowerCase() === sys.name.toLowerCase())) {
      state.discoveredSystems.push(sys);
    }
  }

  const combinedText = [
    input.rawQuery,
    answerDisplay,
    ...facts.map((f) => `${f.label} ${f.value}`),
    ...input.newlyAttachedDocuments.map((d) => d.extractedText ?? ''),
  ].join('\n');

  const llmAnalysis = await runContextLlmAnalysis({
    requestType: input.requestType,
    rawQuery: input.rawQuery,
    companyName: input.profile.companyName,
    industryHint: input.profile.industry.value,
    documentExcerpts: input.newlyAttachedDocuments
      .map((d) => d.extractedText ?? '')
      .join('\n')
      .slice(0, 1800),
    latestNote: `${question.title} -> ${answerDisplay}`,
  });

  if (
    !input.profile.industry.value &&
    (llmAnalysis.industry || detectIndustryFromText(combinedText))
  ) {
    newlyDiscoveredIndustry = llmAnalysis.industry ?? detectIndustryFromText(combinedText);
    state.discoveredIndustry = newlyDiscoveredIndustry;
  }

  const activeScenarios = scoreScenarios(
    input.requestType,
    combinedText,
    state.slotValues,
    llmAnalysis.preferredScenarioId ?? state.primaryScenarioId,
    state.focusedPainId || state.primaryScenarioId === 'universal_process'
      ? state.primaryScenarioId
      : undefined,
  );

  // Keep stability unless another scenario clearly dominates or growth audit specialized
  const currentPrimary = getScenarioById(state.primaryScenarioId);
  const topCandidate = activeScenarios[0];
  let primaryScenario = currentPrimary ?? DIAGNOSTIC_SCENARIOS[0];
  if (
    topCandidate &&
    currentPrimary &&
    topCandidate.id !== currentPrimary.id &&
    (currentPrimary.id === 'growth_and_bottleneck_audit' ||
      topCandidate.score - (activeScenarios.find((s) => s.id === currentPrimary.id)?.score ?? 0) >=
        0.18)
  ) {
    primaryScenario = getScenarioById(topCandidate.id) ?? currentPrimary;
  }
  if (!primaryScenario) {
    throw new Error('Diagnostic KB scenario lookup failed');
  }
  state.primaryScenarioId = primaryScenario.id;

  const classification = buildClassification(
    input.profile,
    primaryScenario,
    combinedText,
    symptoms,
    state.slotValues,
    llmAnalysis.industry,
    llmAnalysis.assumedGoal,
  );

  const hypotheses = evaluateHypotheses(
    primaryScenario,
    combinedText,
    facts,
    state.slotValues,
    state.correctionFeedbackHistory,
    false,
  );

  const nextTurnsCount = input.turnsCount + 1;
  const { sufficiencyScore, nextQuestion, isSufficient } = computeSufficiencyAndNextQuestion(
    primaryScenario,
    state,
    nextTurnsCount,
  );

  if (isSufficient || !nextQuestion) {
    state.proposalRevision = Math.max(
      1,
      state.proposalRevision + (state.proposalRevision === 0 ? 1 : 0),
    );
    const problemProposal = buildProblemProposal(
      input,
      classification,
      symptoms,
      facts,
      hypotheses,
      state,
      state.proposalRevision,
    );

    return {
      snapshot: {
        kbVersion: input.current.kbVersion,
        status: 'awaiting_confirmation',
        sufficiencyScore,
        prepopulatedSlotKeys: input.current.prepopulatedSlotKeys,
        classification,
        activeScenarios,
        symptoms,
        facts,
        hypotheses,
        currentQuestion: null,
        problemProposal,
        result: null,
        engineState: state,
      },
      answerDisplay,
      skipped,
      attachedDocumentIds,
      newlyDiscoveredEmployeeRange,
      newlyDiscoveredSystems,
      newlyDiscoveredIndustry,
    };
  }

  return {
    snapshot: {
      kbVersion: input.current.kbVersion,
      status: 'questioning',
      sufficiencyScore,
      prepopulatedSlotKeys: input.current.prepopulatedSlotKeys,
      classification,
      activeScenarios,
      symptoms,
      facts,
      hypotheses,
      currentQuestion: nextQuestion,
      problemProposal: input.current.problemProposal,
      result: null,
      engineState: state,
    },
    answerDisplay,
    skipped,
    attachedDocumentIds,
    newlyDiscoveredEmployeeRange,
    newlyDiscoveredSystems,
    newlyDiscoveredIndustry,
  };
}

export function applyDataFormatCorrection(
  slots: Record<string, SlotValue>,
  facts: DiagnosticFact[],
  text: string,
) {
  const structure = detectDataStructureHint(text);
  if (!structure) return facts;
  slots.input_data_structure = structure;
  if (!slots.document_format_type || !/xml|csv|скан|ocr/i.test(text)) return facts;

  // Replace the conflicting document answer and any inferred pain from the original description.
  const structured = structure === 'structured_fields';
  if (structured && slots.underlying_pain_symptom === 'unstructured_docs_or_texts') {
    slots.underlying_pain_symptom = null;
  }
  slots.document_format_type = structured ? 'structured_xml_excel' : 'unstructured_scans_pdf';
  return upsertFact(facts, {
    key: 'document_format_type',
    label: 'Формат документов',
    value: structured ? 'Структурированные данные XML / CSV' : 'Сканы документов',
    source: 'answer',
    confirmedByUser: true,
  });
}

export function recalculateDiagnosticConfirmationDraft(
  current: DiagnosticEngineSnapshot,
  query: DiagnosticQuery,
  profile: BusinessProfile,
  edits: UpdateDiagnosticConfirmationDraftRequest,
) {
  const state = structuredClone(current.engineState);
  const slots = state.slotValues;
  let facts = [...current.facts];
  let symptoms = [...current.symptoms];
  const classification = { ...current.classification };
  const setFact = (key: string, label: string, value: string | null, slot: SlotValue = value) => {
    slots[key] = slot;
    facts = value
      ? upsertFact(facts, { key, label, value, source: 'answer', confirmedByUser: true })
      : facts.filter((f) => f.key !== key);
  };

  if (edits.companyName !== undefined) setFact('company_name', 'Компания', profile.companyName);
  if (edits.website !== undefined) setFact('website_reference', 'Сайт компании', profile.website);
  if (edits.industry !== undefined) {
    state.discoveredIndustry = profile.industry.value;
    classification.industry = profile.industry.value ?? 'Отрасль не указана';
    setFact('business_industry', 'Отрасль компании', profile.industry.value);
  }
  if (edits.activities !== undefined)
    setFact('activities', 'Деятельность', edits.activities.join(', '), edits.activities);
  if (edits.employeeRange !== undefined) {
    state.discoveredEmployeeRange = edits.employeeRange;
    setFact(
      'scale_employee_range',
      'Масштаб штата',
      edits.employeeRange ? `${edits.employeeRange} сотрудников` : null,
      edits.employeeRange,
    );
  }
  if (edits.systems !== undefined) {
    state.discoveredSystems = edits.systems;
    const names = edits.systems.map((sys) => sys.name);
    facts = facts.filter(
      (f) => f.key !== 'query_it_systems_hint' && f.key !== 'document_it_systems',
    );
    setFact('current_it_systems', 'Текущие ИТ-системы', names.join(', '), names);
  }
  if (edits.businessDescription !== undefined) {
    state.businessDescription = profile.businessDescription.value ?? '';
    setFact('business_description', 'Описание бизнеса', profile.businessDescription.value);
    symptoms = symptoms.filter((symptom) => symptom.source !== 'business_profile');
    symptoms = extractSymptomsFromText(state.businessDescription, 'business_profile', symptoms);
    const volume = extractVolumeFromText(state.businessDescription);
    const existingVolume = facts.find((f) => f.key === 'process_volume');
    if (!existingVolume || existingVolume.source === 'business_profile') {
      state.weeklyVolume = volume?.weeklyEstimate ?? null;
      slots.process_volume = state.weeklyVolume;
      facts = facts.filter((f) => f.key !== 'process_volume');
      if (volume)
        facts.push({
          key: 'process_volume',
          label: 'Объём операций',
          value: volume.displayText,
          source: 'business_profile',
          confirmedByUser: true,
        });
    }
  }
  if (edits.problemStatement !== undefined) {
    state.customProblemStatement = edits.problemStatement;
    setFact('problem_statement', 'Проблема', edits.problemStatement);
  }
  if (edits.primaryCauses !== undefined) {
    state.customPrimaryCauses = edits.primaryCauses;
    setFact('primary_causes', 'Причины', edits.primaryCauses.join('; '), edits.primaryCauses);
  }
  if (edits.expectedOutcome !== undefined) {
    state.customExpectedOutcome = edits.expectedOutcome;
    classification.assumedGoal = edits.expectedOutcome;
    setFact('expected_outcome', 'Ожидаемый результат', edits.expectedOutcome);
  }
  if (edits.desiredTimeline !== undefined) state.desiredTimeline = edits.desiredTimeline;
  if (edits.definedBudgetRub !== undefined) state.definedBudgetRub = edits.definedBudgetRub;

  const editedText = [
    state.customProblemStatement,
    ...(state.customPrimaryCauses ?? []),
    state.customExpectedOutcome,
    state.businessDescription,
  ]
    .filter(Boolean)
    .join('\n');
  const changedText = [
    edits.problemStatement,
    ...(edits.primaryCauses ?? []),
    edits.expectedOutcome,
    edits.businessDescription,
  ]
    .filter(Boolean)
    .join('\n');
  facts = applyDataFormatCorrection(slots, facts, changedText);
  // Remove only constraints inferred from previous edits. Keep questionnaire and document evidence.
  const baseline = state.constraints.filter((value) => !state.draftConstraints?.includes(value));
  state.draftConstraints = extractConstraintsFromText(editedText, []).filter(
    (value) => !baseline.includes(value),
  );
  state.constraints = [...baseline, ...state.draftConstraints];
  state.proposalRevision++;
  state.expertReview = null;
  classification.symptomSummary = symptoms.map((symptom) => symptom.description);
  const problemProposal = buildProblemProposal(
    query,
    classification,
    symptoms,
    facts,
    current.hypotheses,
    state,
    state.proposalRevision,
  );
  return { engineState: state, facts, classification, symptoms, problemProposal };
}

export async function processDiagnosticConfirmation(
  input: ProcessConfirmationInput,
): Promise<DiagnosticEngineSnapshot> {
  if (input.current.status !== 'awaiting_confirmation') {
    throw new AppError(
      'INVALID_SESSION_STATE',
      'Подтверждение или корректировка проблемы доступны только в статусе awaiting_confirmation.',
      409,
    );
  }

  const state: DiagnosticEngineInternalState = structuredClone(input.current.engineState);
  if (input.desiredTimeline !== undefined) state.desiredTimeline = input.desiredTimeline;
  if (input.definedBudgetRub !== undefined) state.definedBudgetRub = input.definedBudgetRub;
  let facts = structuredClone(input.current.facts);
  let symptoms = structuredClone(input.current.symptoms);

  if (input.decision === 'correct') {
    const note = input.correctionNote?.trim() ?? '';
    if (note.length < 3) {
      throw new AppError(
        'CORRECTION_NOTE_REQUIRED',
        'При выборе корректировки укажите, что именно система поняла неверно (минимум 3 символа).',
        400,
      );
    }

    state.correctionFeedbackHistory.push(note);
    state.expertReview = null;
    state.proposalRevision = Math.max(1, state.proposalRevision) + 1;

    facts = upsertFact(facts, {
      key: `user_correction_${state.proposalRevision}`,
      label: `Корректировка формулировки (ред. ${state.proposalRevision})`,
      value: note,
      source: 'answer',
      confirmedByUser: true,
    });
    symptoms = extractSymptomsFromText(note, 'answer', symptoms);
    state.constraints = extractConstraintsFromText(note, state.constraints);

    facts = applyDataFormatCorrection(state.slotValues, facts, note);

    const combinedText = [
      input.rawQuery,
      note,
      ...state.correctionFeedbackHistory,
      ...facts.map((f) => `${f.label} ${f.value}`),
    ].join('\n');

    const llmAnalysis = await runContextLlmAnalysis({
      requestType: input.requestType,
      rawQuery: input.rawQuery,
      companyName: input.profile.companyName,
      industryHint: input.profile.industry.value,
      documentExcerpts: '',
      latestNote: `Корректировка проблемы заказчиком: ${note}`,
    });

    const activeScenarios = scoreScenarios(
      input.requestType,
      combinedText,
      state.slotValues,
      llmAnalysis.preferredScenarioId,
      state.focusedPainId || state.primaryScenarioId === 'universal_process'
        ? state.primaryScenarioId
        : undefined,
    );

    const previousScenarioId = state.primaryScenarioId;
    const topScenarioId = activeScenarios[0]?.id ?? previousScenarioId;
    const primaryScenario = getScenarioById(topScenarioId) ?? DIAGNOSTIC_SCENARIOS[0];
    if (!primaryScenario) {
      throw new Error('Diagnostic KB scenario lookup failed');
    }
    state.primaryScenarioId = primaryScenario.id;

    const classification = buildClassification(
      input.profile,
      primaryScenario,
      combinedText,
      symptoms,
      state.slotValues,
      llmAnalysis.industry,
      llmAnalysis.assumedGoal,
    );

    const hypotheses = evaluateHypotheses(
      primaryScenario,
      combinedText,
      facts,
      state.slotValues,
      state.correctionFeedbackHistory,
      false,
    );

    const updatedProposal = buildProblemProposal(
      input,
      classification,
      symptoms,
      facts,
      hypotheses,
      state,
      state.proposalRevision,
    );

    // If the user's correction shifted the domain to a different scenario with unanswered core questions, ask 1 targeted clarifying question
    const scenarioShifted = primaryScenario.id !== previousScenarioId;
    const { sufficiencyScore, nextQuestion } = computeSufficiencyAndNextQuestion(
      primaryScenario,
      state,
      input.turnsCount,
    );

    if (scenarioShifted && nextQuestion && input.turnsCount < 6) {
      return {
        kbVersion: input.current.kbVersion,
        status: 'questioning',
        sufficiencyScore: Math.min(0.82, sufficiencyScore),
        prepopulatedSlotKeys: input.current.prepopulatedSlotKeys,
        classification,
        activeScenarios,
        symptoms,
        facts,
        hypotheses,
        currentQuestion: nextQuestion,
        problemProposal: updatedProposal,
        result: null,
        engineState: state,
      };
    }

    return {
      kbVersion: input.current.kbVersion,
      status: 'awaiting_confirmation',
      sufficiencyScore: Math.max(0.85, sufficiencyScore),
      prepopulatedSlotKeys: input.current.prepopulatedSlotKeys,
      classification,
      activeScenarios,
      symptoms,
      facts,
      hypotheses,
      currentQuestion: null,
      problemProposal: updatedProposal,
      result: null,
      engineState: state,
    };
  }

  // decision === 'confirm': unlock final taskCard (10 blocks) & AI-necessity matrix
  const primaryScenario = getScenarioById(state.primaryScenarioId) ?? DIAGNOSTIC_SCENARIOS[0];
  if (!primaryScenario) {
    throw new Error('Diagnostic KB scenario lookup failed');
  }

  const combinedText = [
    input.rawQuery,
    ...state.correctionFeedbackHistory,
    ...facts.map((f) => `${f.label} ${f.value}`),
  ].join('\n');

  const confirmedHypotheses = evaluateHypotheses(
    primaryScenario,
    combinedText,
    facts,
    state.slotValues,
    state.correctionFeedbackHistory,
    true,
  );

  const proposal =
    input.current.problemProposal ??
    buildProblemProposal(
      input,
      input.current.classification,
      symptoms,
      facts,
      confirmedHypotheses,
      state,
      Math.max(1, state.proposalRevision),
    );

  const missingInformation: string[] = [];
  if (state.weeklyVolume === null) {
    missingInformation.push(
      'Точный регулярный объём операций в неделю и средняя стоимость 1 часа ручной работы',
    );
  }
  if (state.constraints.length === 0) {
    missingInformation.push('Ограничения по бюджету, срокам запуска и требованиям ИБ (152-ФЗ)');
  }
  if (!state.slotValues.supporting_spec_upload) {
    missingInformation.push(
      'Примеры реальных документов/выгрузок или действующий регламент процесса',
    );
  }
  for (const hyp of confirmedHypotheses) {
    if (hyp.confidence === 'medium' && hyp.missingVerification) {
      missingInformation.push(hyp.missingVerification);
    }
  }
  if (missingInformation.length === 0) {
    missingInformation.push(
      'Детальные API-доступы и контрольная выборка данных для пилотного запуска',
    );
  }

  const baseAiAssessment = evaluateSolution(
    input,
    input.current.classification,
    symptoms,
    facts,
    confirmedHypotheses,
    state,
  );
  const desiredTimeline = state.desiredTimeline ?? '1_2_months';
  const definedBudgetRub = state.definedBudgetRub ?? null;

  const baseTaskCard: DiagnosticBusinessTaskCard = {
    originalUserQuery: input.rawQuery,
    confirmedProblem: proposal.problemStatement,
    affectedProcesses: proposal.affectedProcesses,
    symptoms: symptoms.length > 0 ? symptoms.map((s) => s.description) : proposal.separatedSymptoms,
    identifiedFacts: facts.map((f) => ({
      label: f.label,
      value: f.value,
      source: f.source,
    })),
    rootCauses:
      state.customPrimaryCauses?.map((cause) => ({
        cause,
        confirmationLevel: 'confirmed' as const,
        evidence: 'Указано заказчиком',
      })) ??
      confirmedHypotheses
        .filter((h) => h.confidence !== 'rejected')
        .slice(0, 4)
        .map((h) => ({
          cause: h.title,
          confirmationLevel: h.confidence,
          evidence:
            h.supportingFacts.length > 0
              ? h.supportingFacts.join('; ')
              : 'Подтверждено в рамках согласования проблемы с заказчиком',
        })),
    businessConsequences: proposal.businessConsequences,
    desiredOutcome: proposal.expectedOutcome,
    knownConstraints:
      state.constraints.length > 0
        ? state.constraints
        : ['Жёсткие технические или регуляторные ограничения на этапе диагностики не заявлены'],
    missingInformation,
  };

  const llmRefinements = await runTaskCardSynthesisLlm({
    taskCard: baseTaskCard,
    aiAssessment: baseAiAssessment,
  });

  const finalTaskCard: DiagnosticBusinessTaskCard = {
    ...baseTaskCard,
    confirmedProblem:
      state.customProblemStatement ??
      llmRefinements.confirmedProblem ??
      baseTaskCard.confirmedProblem,
    desiredOutcome:
      state.customExpectedOutcome ?? llmRefinements.desiredOutcome ?? baseTaskCard.desiredOutcome,
  };

  const finalAiAssessment: AiSuitabilityAssessment = {
    ...baseAiAssessment,
    rationale: llmRefinements.rationale ?? baseAiAssessment.rationale,
    suggestedNextStep: llmRefinements.suggestedNextStep ?? baseAiAssessment.suggestedNextStep,
  };

  if (input.customerNote !== undefined) state.customerNote = input.customerNote.trim() || null;
  const completedAt = new Date().toISOString();
  const result: DiagnosticFinalResult = {
    customerNote: state.customerNote,
    completedAt,
    taskCard: finalTaskCard,
    aiAssessment: finalAiAssessment,
  };
  result.technicalSpec = buildVersionedSpecification(input.profile, state, result, completedAt);
  state.tzVersion = result.technicalSpec.version;
  const { estimatedBudgetRange } = result.technicalSpec;

  return {
    kbVersion: input.current.kbVersion,
    status: 'completed',
    sufficiencyScore: 1,
    prepopulatedSlotKeys: input.current.prepopulatedSlotKeys,
    classification: input.current.classification,
    activeScenarios: input.current.activeScenarios,
    symptoms,
    facts,
    hypotheses: confirmedHypotheses,
    currentQuestion: null,
    problemProposal: { ...proposal, desiredTimeline, definedBudgetRub, estimatedBudgetRange },
    result,
    engineState: state,
  };
}

export function buildVersionedSpecification(
  profile: BusinessProfile,
  state: DiagnosticEngineInternalState,
  result: DiagnosticFinalResult,
  generatedAt = new Date().toISOString(),
  options?: {
    estimatedBudgetRange?: EstimatedBudgetRange;
    additionalFunctionalRequirements?: string[];
  },
) {
  return generateTechnicalSpecification({
    version: (state.tzVersion ?? 0) + 1,
    generatedAt,
    profile,
    description: state.businessDescription,
    taskCard: result.taskCard,
    assessment: result.aiAssessment,
    desiredTimeline: state.desiredTimeline ?? '1_2_months',
    definedBudgetRub: state.definedBudgetRub ?? null,
    estimatedBudgetRange:
      options?.estimatedBudgetRange ?? estimateDiagnosticBudget(result.aiAssessment, state),
    additionalFunctionalRequirements: options?.additionalFunctionalRequirements,
  });
}

export function buildDiagnosticRequestSyncSummary(result: DiagnosticFinalResult): {
  identifiedProblem: string;
  rootCauses: string;
  desiredOutcome: string;
  diagnosticSummary: string;
  recommendedSolution: string;
} {
  const approachLabel = SOLUTION_APPROACH_LABELS[result.aiAssessment.recommendedApproach];
  const rootCausesText = result.taskCard.rootCauses
    .map((rc) => `${rc.cause} (${rc.confirmationLevel})`)
    .join('; ');

  return {
    identifiedProblem: result.taskCard.confirmedProblem,
    rootCauses: rootCausesText || 'Подтверждены в ходе диагностики',
    desiredOutcome: result.taskCard.desiredOutcome,
    diagnosticSummary: `${result.taskCard.affectedProcesses.join(' -> ')} | ${approachLabel}. ${result.aiAssessment.rationale}`,
    recommendedSolution: `${approachLabel}${result.aiAssessment.isAiNeeded ? ' (ИИ целесообразен)' : ' (без ИИ)'}`,
  };
}
