import { randomUUID } from 'node:crypto';
import { findCustomerContactById } from '@api/modules/auth';
import { getCustomerWorkspaceSnapshotByUserId } from '@api/modules/business-profile';
import {
  DESIRED_TIMELINE_LABELS,
  type PartnerExpertiseTrigger,
  type RagCaseMatch,
  type SolutionApproach,
} from '@app/shared';
import {
  getDiagnosticRepository,
  type StoredDiagnosticSession,
  toPublicDiagnosticSession,
} from './diagnostic.repository';
import {
  approachNeedsAi,
  computeDeterministicRagEmbedding,
  type RagCase,
} from './knowledge-base/rag-cases';

export interface DiagnosticProjectForPartnerNetwork {
  sessionId: string;
  businessRequestId: string;
  customerUserId: string;
  projectTitle: string;
  industry: string;
  sessionStatus: string;
  ragCoverage: string | null;
  estimatedComplexity: string | null;
  suggestedTrigger: PartnerExpertiseTrigger;
  updatedAt: string;
}

export interface DiagnosticProjectCustomerContacts {
  companyName: string;
  contactName: string;
  email: string | null;
  phone: string | null;
  companyWebsite: string | null;
}

export interface DiagnosticProjectDraftBrief {
  industry: string;
  businessScale: string;
  identifiedProblem: string;
  primaryDiagnosticSummary: string;
  customerGoals: string;
  budgetRange: string;
  timelineExpectation: string;
  requiredExpertise: string;
}

export interface DiagnosticProjectContextForPartner {
  sessionId: string;
  businessRequestId: string;
  customerUserId: string;
  projectTitle: string;
  suggestedTrigger: PartnerExpertiseTrigger;
  draftBrief: DiagnosticProjectDraftBrief;
  customerContacts: DiagnosticProjectCustomerContacts;
  sensitiveIdentifiers: string[];
}

export interface RecordPartnerDiagnosticReturnInput {
  caseNumber: string;
  partnerDisplayName: string;
  summary: string;
}

export interface PublishPartnerMethodologyInsightInput {
  industry: string;
  problemPattern: string;
  recommendedApproach: string;
  diagnosticTakeaways: string;
}

function deriveProjectTitle(stored: StoredDiagnosticSession): string {
  const publicSession = toPublicDiagnosticSession(stored);
  const candidate =
    publicSession.result?.taskCard.confirmedProblem ||
    publicSession.problemProposal?.problemTitle ||
    publicSession.fastTrackTitle ||
    publicSession.rawQuery ||
    'Проект автоматизации';
  return candidate.trim().slice(0, 120) || 'Проект автоматизации';
}

function deriveSuggestedTrigger(stored: StoredDiagnosticSession): PartnerExpertiseTrigger {
  const ragCoverage = stored.engineState.ragRetrieval?.coverage ?? null;
  const estimatedComplexity = stored.result?.aiAssessment.estimatedComplexity ?? null;
  if (ragCoverage === 'none') {
    return 'out_of_rag';
  }
  if (estimatedComplexity === 'high') {
    return 'high_complexity';
  }
  return 'narrow_industry_specificity';
}

function extractCompanyBrandVariants(companyName: string | null | undefined): string[] {
  if (!companyName) return [];
  const trimmed = companyName.trim();
  if (!trimmed) return [];
  const variants = new Set<string>([trimmed]);
  const withoutLegalForm = trimmed
    .replace(/^(?:ооо|оао|зао|пао|ао|ип|нко|фгуп|муп)\s+/iu, '')
    .replace(/[«»"'„“]/g, '')
    .trim();
  if (withoutLegalForm.length >= 3) {
    variants.add(withoutLegalForm);
  }
  return Array.from(variants);
}

function extractWebsiteVariants(website: string | null | undefined): string[] {
  if (!website) return [];
  const trimmed = website.trim();
  if (!trimmed) return [];
  const variants = new Set<string>([trimmed]);
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    if (url.hostname) {
      variants.add(url.hostname);
      const bare = url.hostname.replace(/^www\./i, '');
      if (bare.length >= 4) {
        variants.add(bare);
      }
    }
  } catch {
    // Ignore malformed URLs, keep raw trimmed value
  }
  return Array.from(variants);
}

function buildAnonymizedBusinessScale(
  profile:
    | NonNullable<Awaited<ReturnType<typeof getCustomerWorkspaceSnapshotByUserId>>>['profile']
    | null,
  systemsCount: number,
  stored: StoredDiagnosticSession,
): string {
  const parts: string[] = [];
  const employeeRange = profile?.employeeRange ?? stored.engineState.discoveredEmployeeRange;
  if (employeeRange) {
    parts.push(`Штат: ${employeeRange} сотрудников`);
  }
  if (profile?.locationsCount && profile.locationsCount > 0) {
    parts.push(`Локаций / площадок: ${profile.locationsCount}`);
  }
  if (profile?.businessModel.value?.trim()) {
    parts.push(`Модель: ${profile.businessModel.value.trim()}`);
  }
  if (profile?.geography.value?.trim()) {
    parts.push(`География: ${profile.geography.value.trim()}`);
  }
  if (systemsCount > 0) {
    parts.push(`Используемых ИТ-систем: ${systemsCount}`);
  }
  if (parts.length === 0) {
    return 'Масштаб бизнеса уточняется на этапе отраслевой диагностики';
  }
  return parts.join('; ').slice(0, 300);
}

function inferSolutionApproachFromInsight(
  input: PublishPartnerMethodologyInsightInput,
): SolutionApproach {
  const combined =
    `${input.problemPattern} ${input.recommendedApproach} ${input.diagnosticTakeaways}`.toLowerCase();
  if (/\b(?:ai|llm|rag|ml|ocr|nlp)\b|ии|нейросет|машинн\w*\s+обучен|распознаван/.test(combined)) {
    return 'combined_solution';
  }
  if (/интеграц|webhook|вебхук|\bapi\b|1с|erp|mes|эдо|синхрониз/.test(combined)) {
    return 'system_integration';
  }
  if (/регламент|организац|роли|sla|обучен/.test(combined)) {
    return 'organizational_change';
  }
  if (/кастомн|разработк|собственн\w*\s+модул/.test(combined)) {
    return 'custom_development';
  }
  return 'process_optimization';
}

export async function listDiagnosticProjectsForPartnerNetwork(): Promise<
  DiagnosticProjectForPartnerNetwork[]
> {
  const sessions = await getDiagnosticRepository().listAllSessions();
  const workspaceCache = new Map<
    string,
    Awaited<ReturnType<typeof getCustomerWorkspaceSnapshotByUserId>>
  >();

  const results: DiagnosticProjectForPartnerNetwork[] = [];
  for (const stored of sessions) {
    if (!workspaceCache.has(stored.createdByUserId)) {
      workspaceCache.set(
        stored.createdByUserId,
        await getCustomerWorkspaceSnapshotByUserId(stored.createdByUserId),
      );
    }
    const workspace = workspaceCache.get(stored.createdByUserId) ?? null;
    const industry =
      workspace?.profile.industry.value?.trim() ||
      stored.classification.industry ||
      'Отрасль не уточнена';
    const ragCoverage = stored.engineState.ragRetrieval?.coverage ?? null;
    const estimatedComplexity = stored.result?.aiAssessment.estimatedComplexity ?? null;

    results.push({
      sessionId: stored.id,
      businessRequestId: stored.businessRequestId,
      customerUserId: stored.createdByUserId,
      projectTitle: deriveProjectTitle(stored),
      industry,
      sessionStatus: stored.status,
      ragCoverage,
      estimatedComplexity,
      suggestedTrigger: deriveSuggestedTrigger(stored),
      updatedAt: stored.updatedAt,
    });
  }

  return results;
}

export async function getDiagnosticProjectContextForPartner(
  sessionId: string,
): Promise<DiagnosticProjectContextForPartner | null> {
  const stored = await getDiagnosticRepository().findSessionById(sessionId);
  if (!stored) {
    return null;
  }

  const [workspace, customerContact] = await Promise.all([
    getCustomerWorkspaceSnapshotByUserId(stored.createdByUserId),
    findCustomerContactById(stored.createdByUserId),
  ]);

  const publicSession = toPublicDiagnosticSession(stored);
  const industry =
    workspace?.profile.industry.value?.trim() ||
    publicSession.classification.industry ||
    'Отрасль уточняется';

  const businessScale = buildAnonymizedBusinessScale(
    workspace?.profile ?? null,
    workspace?.systems.length ?? stored.engineState.discoveredSystems.length,
    stored,
  );

  const identifiedProblem = (
    publicSession.result?.taskCard.confirmedProblem ||
    publicSession.problemProposal?.problemStatement ||
    publicSession.rawQuery ||
    'Требуется отраслевая диагностика выявленной проблемы'
  )
    .trim()
    .slice(0, 2000);

  const summaryParts: string[] = [];
  if (publicSession.classification.processFamilyL1) {
    summaryParts.push(`Процесс: ${publicSession.classification.processFamilyL1}.`);
  }
  if (publicSession.symptoms.length > 0) {
    summaryParts.push(
      `Симптомы: ${publicSession.symptoms
        .slice(0, 3)
        .map((s) => s.description)
        .join('; ')}.`,
    );
  }
  if (publicSession.facts.length > 0) {
    summaryParts.push(
      `Подтверждённые факты: ${publicSession.facts
        .slice(0, 4)
        .map((f) => `${f.label}: ${f.value}`)
        .join('; ')}.`,
    );
  }
  if (publicSession.result?.aiAssessment.rationale) {
    summaryParts.push(
      `Оценка первичной диагностики: ${publicSession.result.aiAssessment.rationale}`,
    );
  }
  if (publicSession.ragRetrieval?.coverage === 'none') {
    summaryParts.push(
      'Кейс выходит за пределы типовой базы прецедентов RAG и требует отраслевой экспертизы.',
    );
  }
  const primaryDiagnosticSummary = (
    summaryParts.join(' ').trim() ||
    `Первичная диагностика в статусе «${publicSession.status}»: ${identifiedProblem}`
  ).slice(0, 3000);

  const customerGoals = (
    publicSession.result?.taskCard.desiredOutcome ||
    publicSession.problemProposal?.expectedOutcome ||
    publicSession.classification.assumedGoal ||
    'Определить целевое отраслевое решение и снизить операционные потери'
  )
    .trim()
    .slice(0, 1500);

  const definedBudgetRub =
    publicSession.result?.technicalSpec?.definedBudgetRub ??
    publicSession.problemProposal?.definedBudgetRub ??
    stored.engineState.definedBudgetRub ??
    null;
  const estimatedBudgetLabel =
    publicSession.result?.technicalSpec?.estimatedBudgetRange.formattedLabel ??
    publicSession.problemProposal?.estimatedBudgetRange?.formattedLabel ??
    null;
  const budgetRange =
    definedBudgetRub !== null
      ? `Ориентир заказчика: ${definedBudgetRub.toLocaleString('ru-RU')} ₽`
      : estimatedBudgetLabel || 'Бюджет уточняется на этапе согласования условий';

  const timelineKey =
    publicSession.result?.technicalSpec?.desiredTimeline ??
    publicSession.problemProposal?.desiredTimeline ??
    stored.engineState.desiredTimeline ??
    null;
  const timelineExpectation = timelineKey
    ? DESIRED_TIMELINE_LABELS[timelineKey]
    : 'Сроки уточняются (ориентир 1–3 месяца)';

  const requiredExpertise =
    `Отраслевая экспертиза по направлению «${industry}» (${publicSession.classification.processFamilyL1 || 'профильный процесс'}): углублённая диагностика специфики, валидация ограничений и формирование рекомендаций по реализации.`.slice(
      0,
      1500,
    );

  const companyName =
    workspace?.profile.companyName?.trim() ||
    customerContact?.companyName?.trim() ||
    'Компания заказчика';
  const contactName = customerContact?.fullName?.trim() || 'Представитель заказчика';
  const email = customerContact?.email ?? null;
  const phone = customerContact?.phone ?? null;
  const companyWebsite =
    workspace?.profile.website?.trim() ||
    customerContact?.companyWebsite?.trim() ||
    publicSession.websiteUrl?.trim() ||
    null;

  const sensitiveSet = new Set<string>();
  for (const variant of extractCompanyBrandVariants(companyName)) {
    sensitiveSet.add(variant);
  }
  for (const variant of extractCompanyBrandVariants(customerContact?.companyName)) {
    sensitiveSet.add(variant);
  }
  if (workspace?.profile.inn?.trim()) {
    sensitiveSet.add(workspace.profile.inn.trim());
  }
  for (const variant of extractWebsiteVariants(companyWebsite)) {
    sensitiveSet.add(variant);
  }
  for (const variant of extractWebsiteVariants(publicSession.websiteUrl)) {
    sensitiveSet.add(variant);
  }
  if (email) {
    sensitiveSet.add(email);
  }
  if (phone) {
    sensitiveSet.add(phone);
  }
  if (contactName && contactName !== 'Представитель заказчика') {
    sensitiveSet.add(contactName);
  }

  return {
    sessionId: stored.id,
    businessRequestId: stored.businessRequestId,
    customerUserId: stored.createdByUserId,
    projectTitle: deriveProjectTitle(stored),
    suggestedTrigger: deriveSuggestedTrigger(stored),
    draftBrief: {
      industry: industry.slice(0, 200),
      businessScale,
      identifiedProblem,
      primaryDiagnosticSummary,
      customerGoals,
      budgetRange: budgetRange.slice(0, 300),
      timelineExpectation: timelineExpectation.slice(0, 300),
      requiredExpertise,
    },
    customerContacts: {
      companyName,
      contactName,
      email,
      phone,
      companyWebsite,
    },
    sensitiveIdentifiers: Array.from(sensitiveSet).filter((item) => item.trim().length >= 3),
  };
}

export async function recordPartnerDiagnosticReturnToSession(
  sessionId: string,
  input: RecordPartnerDiagnosticReturnInput,
): Promise<boolean> {
  const repository = getDiagnosticRepository();
  const stored = await repository.findSessionById(sessionId);
  if (!stored) {
    return false;
  }

  const returnLabel = 'Итоги отраслевой экспертизы партнёра';
  const formattedValue = `[${input.caseNumber} · ${input.partnerDisplayName}] ${input.summary.trim()}`;

  const facts = structuredClone(stored.facts).filter(
    (fact) => fact.key !== 'partner_expert_diagnostic_return',
  );
  facts.push({
    key: 'partner_expert_diagnostic_return',
    label: returnLabel,
    value: formattedValue,
    source: 'business_profile',
    confirmedByUser: true,
  });

  const engineState = structuredClone(stored.engineState);
  const returnNoteLine = `Возврат после отраслевой диагностики партнёра (${input.caseNumber}, ${input.partnerDisplayName}): ${input.summary.trim()}`;
  const existingNote = engineState.customerNote?.trim() ?? '';
  if (!existingNote.includes(returnNoteLine)) {
    engineState.customerNote = existingNote
      ? `${existingNote}\n${returnNoteLine}`.slice(0, 2000)
      : returnNoteLine.slice(0, 2000);
  }

  const result = stored.result ? structuredClone(stored.result) : null;
  if (result) {
    result.taskCard.identifiedFacts = result.taskCard.identifiedFacts.filter(
      (fact) => fact.label !== returnLabel,
    );
    result.taskCard.identifiedFacts.push({
      label: returnLabel,
      value: formattedValue,
      source: 'business_profile',
    });
  }

  await repository.updateSession(stored.id, {
    facts,
    engineState,
    ...(result ? { result } : {}),
  });

  return true;
}

export async function publishPartnerMethodologyInsightToRag(
  input: PublishPartnerMethodologyInsightInput,
): Promise<string> {
  const ragCaseId = `partner-insight-${randomUUID()}`;
  const approach = inferSolutionApproachFromInsight(input);
  const embeddingSource = `${input.industry} ${input.problemPattern} ${input.recommendedApproach} ${input.diagnosticTakeaways}`;
  const item: RagCase = {
    id: ragCaseId,
    details: {
      clusterTitle: `Отраслевой инсайт: ${input.industry.trim().slice(0, 80)}`,
      industry: input.industry.trim(),
      problemSummary: input.problemPattern.trim(),
      rootCauseSummary: input.diagnosticTakeaways.trim(),
      solutionBlueprint: input.recommendedApproach.trim(),
      recommendedApproach: approach,
      isAiNeeded: approachNeedsAi(approach),
      expectedPilotKpi: 'Измеримое снижение целевых операционных потерь на пилотном участке',
    },
    embedding: computeDeterministicRagEmbedding(embeddingSource),
  };

  await getDiagnosticRepository().insertRagCase(item);
  return ragCaseId;
}

export async function searchDiagnosticRagByQuery(query: string): Promise<RagCaseMatch[]> {
  return getDiagnosticRepository().searchRagCases(query);
}
