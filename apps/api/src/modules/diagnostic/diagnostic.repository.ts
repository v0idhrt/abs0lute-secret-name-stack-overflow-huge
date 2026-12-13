import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import { AppError } from '@api/core/errors';
import type {
  ActiveScenarioSummary,
  DiagnosticAnswerFormat,
  DiagnosticClassification,
  DiagnosticFact,
  DiagnosticFinalResult,
  DiagnosticQuestion,
  DiagnosticSession,
  DiagnosticSessionStatus,
  DiagnosticSessionSummary,
  DiagnosticSymptom,
  DiagnosticTurnRecord,
  ProblemConfirmationProposal,
  RagCaseMatch,
  RequestType,
  RootCauseHypothesis,
} from '@app/shared';
import { and, asc, cosineDistance, desc, eq } from 'drizzle-orm';
import type { DiagnosticEngineInternalState } from './diagnostic.engine';
import {
  type DiagnosticSessionRow,
  type DiagnosticTurnRow,
  diagnosticRagCases,
  diagnosticSessions,
  diagnosticTurns,
} from './diagnostic.schema';
import {
  computeDeterministicRagEmbedding,
  RAG_SEED_CASES,
  type RagCase,
  rankRagCases,
} from './knowledge-base/rag-cases';

export async function seedDiagnosticRagCases(db: ReturnType<typeof getDb>): Promise<void> {
  await db.insert(diagnosticRagCases).values(RAG_SEED_CASES).onConflictDoNothing();
}

export interface StoredDiagnosticSession extends DiagnosticSession {
  engineState: DiagnosticEngineInternalState;
}

export interface CreateDiagnosticSessionRecordInput {
  businessProfileId: string;
  businessRequestId: string;
  createdByUserId: string;
  kbVersion: string;
  requestType: RequestType;
  rawQuery: string;
  websiteUrl: string | null;
  attachedDocumentIds: string[];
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
  sourceProjectId?: string | null;
  preselectedContractorId?: string | null;
  isFastTrack?: boolean;
  usePreviousContext?: boolean;
  fastTrackTitle?: string | null;
  substantialChangeDetected?: boolean;
  substantialChangeReason?: string | null;
  engineState: DiagnosticEngineInternalState;
}

export interface UpdateDiagnosticSessionRecordPatch {
  websiteUrl?: string | null;
  prepopulatedSlotKeys?: string[];
  attachedDocumentIds?: string[];
  status?: DiagnosticSessionStatus;
  sufficiencyScore?: number;
  classification?: DiagnosticClassification;
  activeScenarios?: ActiveScenarioSummary[];
  symptoms?: DiagnosticSymptom[];
  facts?: DiagnosticFact[];
  hypotheses?: RootCauseHypothesis[];
  currentQuestion?: DiagnosticQuestion | null;
  problemProposal?: ProblemConfirmationProposal | null;
  result?: DiagnosticFinalResult | null;
  sourceProjectId?: string | null;
  preselectedContractorId?: string | null;
  isFastTrack?: boolean;
  usePreviousContext?: boolean;
  fastTrackTitle?: string | null;
  substantialChangeDetected?: boolean;
  substantialChangeReason?: string | null;
  engineState?: DiagnosticEngineInternalState;
}

export interface CreateDiagnosticTurnRecordInput {
  sessionId: string;
  stepNumber: number;
  question: DiagnosticQuestion;
  answerDisplay: string;
  answeredFormat: DiagnosticAnswerFormat;
  skipped: boolean;
  attachedDocumentIds: string[];
  rawAnswerPayload: Record<string, unknown>;
}

export interface DiagnosticRepository {
  searchRagCases(query: string): Promise<RagCaseMatch[]>;
  insertRagCase(item: RagCase): Promise<void>;
  listAllSessions(): Promise<StoredDiagnosticSession[]>;
  listSessionsByProfileId(
    profileId: string,
    businessRequestId?: string,
  ): Promise<DiagnosticSessionSummary[]>;
  findSessionById(sessionId: string): Promise<StoredDiagnosticSession | null>;
  createSession(input: CreateDiagnosticSessionRecordInput): Promise<StoredDiagnosticSession>;
  updateSession(
    sessionId: string,
    patch: UpdateDiagnosticSessionRecordPatch,
    expectedUpdatedAt?: string,
  ): Promise<StoredDiagnosticSession>;
  appendTurn(input: CreateDiagnosticTurnRecordInput): Promise<DiagnosticTurnRecord>;
}

function projectEngineState(state: DiagnosticEngineInternalState) {
  return {
    ...state.customerDiagnostic,
    detectedPains: state.detectedPains ?? [],
    focusedPainId: state.focusedPainId ?? null,
    deferredRequestIds: state.deferredRequestIds ?? [],
    ragRetrieval: state.ragRetrieval,
    expertReview: state.expertReview ?? null,
  };
}

export function toPublicDiagnosticSession(session: StoredDiagnosticSession): DiagnosticSession {
  const { engineState, ...publicSession } = session;
  return {
    ...publicSession,
    ...projectEngineState(engineState),
    // Enforce strict confirmation gate invariant on serialization as well
    result: publicSession.status === 'completed' ? publicSession.result : null,
  };
}

function mapTurnRow(row: DiagnosticTurnRow): DiagnosticTurnRecord {
  return {
    id: row.id,
    stepNumber: row.stepNumber,
    question: row.question,
    answerDisplay: row.answerDisplay,
    answeredFormat: row.answeredFormat,
    skipped: row.skipped,
    attachedDocumentIds: row.attachedDocumentIds,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapSessionRow(
  row: DiagnosticSessionRow,
  turns: DiagnosticTurnRecord[],
): StoredDiagnosticSession {
  return {
    id: row.id,
    businessProfileId: row.businessProfileId,
    businessRequestId: row.businessRequestId,
    createdByUserId: row.createdByUserId,
    kbVersion: row.kbVersion,
    requestType: row.requestType,
    rawQuery: row.rawQuery,
    websiteUrl: row.websiteUrl ?? null,
    attachedDocumentIds: row.attachedDocumentIds,
    status: row.status,
    sufficiencyScore: row.sufficiencyScore,
    prepopulatedSlotKeys: row.prepopulatedSlotKeys,
    classification: row.classification,
    activeScenarios: row.activeScenarios,
    symptoms: row.symptoms,
    facts: row.facts,
    hypotheses: row.hypotheses,
    turns,
    currentQuestion: row.currentQuestion ?? null,
    problemProposal: row.problemProposal ?? null,
    result: row.status === 'completed' ? (row.result ?? null) : null,
    sourceProjectId: row.sourceProjectId ?? null,
    preselectedContractorId: row.preselectedContractorId ?? null,
    isFastTrack: row.isFastTrack,
    usePreviousContext: row.usePreviousContext,
    fastTrackTitle: row.fastTrackTitle ?? null,
    substantialChangeDetected: row.substantialChangeDetected,
    substantialChangeReason: row.substantialChangeReason ?? null,
    engineState: row.engineState,
    ...projectEngineState(row.engineState),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSummary(
  session: Pick<
    StoredDiagnosticSession,
    | 'id'
    | 'businessRequestId'
    | 'requestType'
    | 'rawQuery'
    | 'status'
    | 'sufficiencyScore'
    | 'engineState'
    | 'classification'
    | 'result'
    | 'sourceProjectId'
    | 'preselectedContractorId'
    | 'isFastTrack'
    | 'fastTrackTitle'
    | 'createdAt'
    | 'updatedAt'
  >,
  turnsCount: number,
): DiagnosticSessionSummary {
  const completedResult = session.status === 'completed' ? session.result : null;
  const document = session.engineState.customerDiagnostic?.tzDocument;
  const spec = completedResult?.technicalSpec;
  return {
    id: session.id,
    businessRequestId: session.businessRequestId,
    requestType: session.requestType,
    rawQuery: session.rawQuery,
    status: session.status,
    sufficiencyScore: session.sufficiencyScore,
    title: session.fastTrackTitle ?? spec?.title ?? session.rawQuery.slice(0, 120),
    tzVersion: document?.version ?? spec?.version ?? session.engineState.tzVersion ?? null,
    budgetMin: document ? document.budgetMin : (spec?.definedBudgetRub ?? null),
    budgetMax: document ? document.budgetMax : (spec?.definedBudgetRub ?? null),
    tzApproved: Boolean(spec?.approvedAt),
    tzApprovedAt: spec?.approvedAt ?? null,
    turnsCount,
    ragCoverage: session.engineState.ragRetrieval?.coverage,
    expertReviewStatus: session.engineState.expertReview?.status ?? null,
    sourceProjectId: session.sourceProjectId ?? null,
    preselectedContractorId: session.preselectedContractorId ?? null,
    isFastTrack: session.isFastTrack ?? false,
    fastTrackTitle: session.fastTrackTitle ?? null,
    businessFunctionL0: session.classification.businessFunctionL0,
    processFamilyL1: session.classification.processFamilyL1,
    confirmedProblem: completedResult?.taskCard.confirmedProblem ?? null,
    recommendedApproach: completedResult?.aiAssessment.recommendedApproach ?? null,
    isAiNeeded: completedResult ? completedResult.aiAssessment.isAiNeeded : null,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export class DrizzleDiagnosticRepository implements DiagnosticRepository {
  async searchRagCases(query: string): Promise<RagCaseMatch[]> {
    const embedding = computeDeterministicRagEmbedding(query);
    const rows = await getDb()
      .select()
      .from(diagnosticRagCases)
      .orderBy(cosineDistance(diagnosticRagCases.embedding, embedding), diagnosticRagCases.id)
      .limit(24);
    if (!rows.length) await seedDiagnosticRagCases(getDb());
    return rankRagCases(query, rows.length ? rows : RAG_SEED_CASES, embedding);
  }

  async insertRagCase(item: RagCase): Promise<void> {
    await getDb().insert(diagnosticRagCases).values(item).onConflictDoNothing();
  }

  async listAllSessions(): Promise<StoredDiagnosticSession[]> {
    const rows = await getDb()
      .select()
      .from(diagnosticSessions)
      .orderBy(desc(diagnosticSessions.updatedAt));
    return rows.map((row) => mapSessionRow(row, []));
  }

  async listSessionsByProfileId(
    profileId: string,
    businessRequestId?: string,
  ): Promise<DiagnosticSessionSummary[]> {
    const db = getDb();
    const condition = businessRequestId
      ? and(
          eq(diagnosticSessions.businessProfileId, profileId),
          eq(diagnosticSessions.businessRequestId, businessRequestId),
        )
      : eq(diagnosticSessions.businessProfileId, profileId);

    const rows = await db
      .select()
      .from(diagnosticSessions)
      .where(condition)
      .orderBy(desc(diagnosticSessions.updatedAt));

    const summaries: DiagnosticSessionSummary[] = [];
    for (const row of rows) {
      const turnRows = await db
        .select({ id: diagnosticTurns.id })
        .from(diagnosticTurns)
        .where(eq(diagnosticTurns.sessionId, row.id));
      summaries.push(toSummary(mapSessionRow(row, []), turnRows.length));
    }

    return summaries;
  }

  async findSessionById(sessionId: string): Promise<StoredDiagnosticSession | null> {
    const db = getDb();
    const [row] = await db
      .select()
      .from(diagnosticSessions)
      .where(eq(diagnosticSessions.id, sessionId))
      .limit(1);

    if (!row) {
      return null;
    }

    const turnRows = await db
      .select()
      .from(diagnosticTurns)
      .where(eq(diagnosticTurns.sessionId, row.id))
      .orderBy(asc(diagnosticTurns.stepNumber));

    return mapSessionRow(row, turnRows.map(mapTurnRow));
  }

  async createSession(input: CreateDiagnosticSessionRecordInput): Promise<StoredDiagnosticSession> {
    const now = new Date();
    const [row] = await getDb()
      .insert(diagnosticSessions)
      .values({
        businessProfileId: input.businessProfileId,
        businessRequestId: input.businessRequestId,
        createdByUserId: input.createdByUserId,
        kbVersion: input.kbVersion,
        requestType: input.requestType,
        rawQuery: input.rawQuery,
        websiteUrl: input.websiteUrl,
        attachedDocumentIds: input.attachedDocumentIds,
        status: input.status,
        sufficiencyScore: input.sufficiencyScore,
        prepopulatedSlotKeys: input.prepopulatedSlotKeys,
        classification: input.classification,
        activeScenarios: input.activeScenarios,
        symptoms: input.symptoms,
        facts: input.facts,
        hypotheses: input.hypotheses,
        currentQuestion: input.currentQuestion,
        problemProposal: input.problemProposal,
        result: input.status === 'completed' ? input.result : null,
        sourceProjectId: input.sourceProjectId ?? null,
        preselectedContractorId: input.preselectedContractorId ?? null,
        isFastTrack: input.isFastTrack ?? false,
        usePreviousContext: input.usePreviousContext ?? false,
        fastTrackTitle: input.fastTrackTitle ?? null,
        substantialChangeDetected: input.substantialChangeDetected ?? false,
        substantialChangeReason: input.substantialChangeReason ?? null,
        engineState: input.engineState,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to create diagnostic session');
    }

    return mapSessionRow(row, []);
  }

  async updateSession(
    sessionId: string,
    patch: UpdateDiagnosticSessionRecordPatch,
    expectedUpdatedAt?: string,
  ): Promise<StoredDiagnosticSession> {
    const db = getDb();
    const [row] = await db
      .update(diagnosticSessions)
      .set({
        ...patch,
        updatedAt: new Date(
          Math.max(Date.now(), expectedUpdatedAt ? Date.parse(expectedUpdatedAt) + 1 : 0),
        ),
      })
      .where(
        and(
          eq(diagnosticSessions.id, sessionId),
          expectedUpdatedAt
            ? eq(diagnosticSessions.updatedAt, new Date(expectedUpdatedAt))
            : undefined,
        ),
      )
      .returning();

    if (!row) {
      throw new AppError('DIAGNOSTIC_SESSION_CHANGED', 'Сессия диагностики изменилась', 409);
    }

    const turnRows = await db
      .select()
      .from(diagnosticTurns)
      .where(eq(diagnosticTurns.sessionId, row.id))
      .orderBy(asc(diagnosticTurns.stepNumber));

    return mapSessionRow(row, turnRows.map(mapTurnRow));
  }

  async appendTurn(input: CreateDiagnosticTurnRecordInput): Promise<DiagnosticTurnRecord> {
    const [row] = await getDb()
      .insert(diagnosticTurns)
      .values({
        sessionId: input.sessionId,
        stepNumber: input.stepNumber,
        question: input.question,
        answerDisplay: input.answerDisplay,
        answeredFormat: input.answeredFormat,
        skipped: input.skipped,
        attachedDocumentIds: input.attachedDocumentIds,
        rawAnswerPayload: input.rawAnswerPayload,
        createdAt: new Date(),
      })
      .returning();

    if (!row) {
      throw new Error('Failed to append diagnostic turn');
    }

    return mapTurnRow(row);
  }
}

export class InMemoryDiagnosticRepository implements DiagnosticRepository {
  private readonly sessionsById = new Map<string, StoredDiagnosticSession>();

  private ragCases = new Map(RAG_SEED_CASES.map((item) => [item.id, item]));

  async searchRagCases(query: string): Promise<RagCaseMatch[]> {
    return rankRagCases(
      query,
      [...this.ragCases.values()],
      computeDeterministicRagEmbedding(query),
    );
  }

  async insertRagCase(item: RagCase): Promise<void> {
    this.ragCases.set(item.id, item);
  }

  reset(): void {
    this.ragCases = new Map(RAG_SEED_CASES.map((item) => [item.id, item]));
    this.sessionsById.clear();
  }

  async listAllSessions(): Promise<StoredDiagnosticSession[]> {
    return Array.from(this.sessionsById.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((session) => structuredClone(session));
  }

  async listSessionsByProfileId(
    profileId: string,
    businessRequestId?: string,
  ): Promise<DiagnosticSessionSummary[]> {
    const filtered = Array.from(this.sessionsById.values())
      .filter((session) => {
        if (session.businessProfileId !== profileId) return false;
        if (businessRequestId && session.businessRequestId !== businessRequestId) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return filtered.map((session) => toSummary(session, session.turns.length));
  }

  async findSessionById(sessionId: string): Promise<StoredDiagnosticSession | null> {
    const found = this.sessionsById.get(sessionId);
    return found ? structuredClone(found) : null;
  }

  async createSession(input: CreateDiagnosticSessionRecordInput): Promise<StoredDiagnosticSession> {
    const nowIso = new Date().toISOString();
    const session: StoredDiagnosticSession = {
      id: randomUUID(),
      businessProfileId: input.businessProfileId,
      businessRequestId: input.businessRequestId,
      createdByUserId: input.createdByUserId,
      kbVersion: input.kbVersion,
      requestType: input.requestType,
      rawQuery: input.rawQuery,
      websiteUrl: input.websiteUrl,
      attachedDocumentIds: [...input.attachedDocumentIds],
      status: input.status,
      sufficiencyScore: input.sufficiencyScore,
      prepopulatedSlotKeys: [...input.prepopulatedSlotKeys],
      classification: structuredClone(input.classification),
      activeScenarios: structuredClone(input.activeScenarios),
      symptoms: structuredClone(input.symptoms),
      facts: structuredClone(input.facts),
      hypotheses: structuredClone(input.hypotheses),
      turns: [],
      currentQuestion: structuredClone(input.currentQuestion),
      problemProposal: structuredClone(input.problemProposal),
      result: input.status === 'completed' ? structuredClone(input.result) : null,
      sourceProjectId: input.sourceProjectId ?? null,
      preselectedContractorId: input.preselectedContractorId ?? null,
      isFastTrack: input.isFastTrack ?? false,
      usePreviousContext: input.usePreviousContext ?? false,
      fastTrackTitle: input.fastTrackTitle ?? null,
      substantialChangeDetected: input.substantialChangeDetected ?? false,
      substantialChangeReason: input.substantialChangeReason ?? null,
      engineState: structuredClone(input.engineState),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.sessionsById.set(session.id, structuredClone(session));
    return structuredClone(session);
  }

  async updateSession(
    sessionId: string,
    patch: UpdateDiagnosticSessionRecordPatch,
    expectedUpdatedAt?: string,
  ): Promise<StoredDiagnosticSession> {
    const existing = this.sessionsById.get(sessionId);
    if (!existing) {
      throw new Error('Diagnostic session not found');
    }

    if (expectedUpdatedAt && existing.updatedAt !== expectedUpdatedAt) {
      throw new AppError('DIAGNOSTIC_SESSION_CHANGED', 'Сессия диагностики изменилась', 409);
    }
    const nextStatus = patch.status ?? existing.status;
    const updated: StoredDiagnosticSession = {
      ...existing,
      ...patch,
      result:
        nextStatus === 'completed'
          ? structuredClone(patch.result !== undefined ? patch.result : existing.result)
          : null,
      updatedAt: new Date(Math.max(Date.now(), Date.parse(existing.updatedAt) + 1)).toISOString(),
    };

    this.sessionsById.set(sessionId, structuredClone(updated));
    return structuredClone(updated);
  }

  async appendTurn(input: CreateDiagnosticTurnRecordInput): Promise<DiagnosticTurnRecord> {
    const existing = this.sessionsById.get(input.sessionId);
    if (!existing) {
      throw new Error('Diagnostic session not found');
    }

    const turn: DiagnosticTurnRecord = {
      id: randomUUID(),
      stepNumber: input.stepNumber,
      question: structuredClone(input.question),
      answerDisplay: input.answerDisplay,
      answeredFormat: input.answeredFormat,
      skipped: input.skipped,
      attachedDocumentIds: [...input.attachedDocumentIds],
      createdAt: new Date().toISOString(),
    };

    existing.turns.push(turn);
    existing.updatedAt = new Date().toISOString();
    this.sessionsById.set(input.sessionId, structuredClone(existing));
    return structuredClone(turn);
  }
}

const inMemoryDiagnosticRepository = new InMemoryDiagnosticRepository();
let drizzleDiagnosticRepository: DrizzleDiagnosticRepository | null = null;

export function getDiagnosticRepository(): DiagnosticRepository {
  if (!config.DATABASE_URL) {
    return inMemoryDiagnosticRepository;
  }

  if (!drizzleDiagnosticRepository) {
    drizzleDiagnosticRepository = new DrizzleDiagnosticRepository();
  }

  return drizzleDiagnosticRepository;
}

export function resetDiagnosticRepository(): void {
  inMemoryDiagnosticRepository.reset();
}
