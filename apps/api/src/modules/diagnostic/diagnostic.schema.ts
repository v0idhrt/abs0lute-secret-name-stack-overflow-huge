import type {
  ActiveScenarioSummary,
  DiagnosticAnswerFormat,
  DiagnosticClassification,
  DiagnosticFact,
  DiagnosticFinalResult,
  DiagnosticQuestion,
  DiagnosticSessionStatus,
  DiagnosticSymptom,
  ProblemConfirmationProposal,
  RagCaseMatch,
  RequestType,
  RootCauseHypothesis,
} from '@app/shared';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';
import type { DiagnosticEngineInternalState } from './diagnostic.engine';

export const diagnosticSessions = pgTable(
  'diagnostic_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessProfileId: uuid('business_profile_id').notNull(),
    businessRequestId: uuid('business_request_id').notNull(),
    createdByUserId: uuid('created_by_user_id').notNull(),
    kbVersion: text('kb_version').notNull().default('v1'),
    requestType: text('request_type').$type<RequestType>().notNull(),
    rawQuery: text('raw_query').notNull(),
    websiteUrl: text('website_url'),
    attachedDocumentIds: jsonb('attached_document_ids').$type<string[]>().notNull().default([]),
    status: text('status').$type<DiagnosticSessionStatus>().notNull().default('questioning'),
    sufficiencyScore: doublePrecision('sufficiency_score').notNull().default(0),
    prepopulatedSlotKeys: jsonb('prepopulated_slot_keys').$type<string[]>().notNull().default([]),
    classification: jsonb('classification').$type<DiagnosticClassification>().notNull(),
    activeScenarios: jsonb('active_scenarios')
      .$type<ActiveScenarioSummary[]>()
      .notNull()
      .default([]),
    symptoms: jsonb('symptoms').$type<DiagnosticSymptom[]>().notNull().default([]),
    facts: jsonb('facts').$type<DiagnosticFact[]>().notNull().default([]),
    hypotheses: jsonb('hypotheses').$type<RootCauseHypothesis[]>().notNull().default([]),
    currentQuestion: jsonb('current_question').$type<DiagnosticQuestion | null>().default(null),
    problemProposal: jsonb('problem_proposal')
      .$type<ProblemConfirmationProposal | null>()
      .default(null),
    result: jsonb('result').$type<DiagnosticFinalResult | null>().default(null),
    sourceProjectId: uuid('source_project_id'),
    preselectedContractorId: text('preselected_contractor_id'),
    isFastTrack: boolean('is_fast_track').notNull().default(false),
    usePreviousContext: boolean('use_previous_context').notNull().default(false),
    fastTrackTitle: text('fast_track_title'),
    substantialChangeDetected: boolean('substantial_change_detected').notNull().default(false),
    substantialChangeReason: text('substantial_change_reason'),
    engineState: jsonb('engine_state').$type<DiagnosticEngineInternalState>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('diagnostic_sessions_profile_idx').on(table.businessProfileId),
    index('diagnostic_sessions_request_idx').on(table.businessRequestId),
  ],
);

export const diagnosticTurns = pgTable(
  'diagnostic_turns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => diagnosticSessions.id, { onDelete: 'cascade' }),
    stepNumber: integer('step_number').notNull(),
    question: jsonb('question').$type<DiagnosticQuestion>().notNull(),
    answerDisplay: text('answer_display').notNull(),
    answeredFormat: text('answered_format').$type<DiagnosticAnswerFormat>().notNull(),
    skipped: boolean('skipped').notNull().default(false),
    attachedDocumentIds: jsonb('attached_document_ids').$type<string[]>().notNull().default([]),
    rawAnswerPayload: jsonb('raw_answer_payload')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('diagnostic_turns_session_idx').on(table.sessionId)],
);

export type DiagnosticSessionRow = typeof diagnosticSessions.$inferSelect;
export type NewDiagnosticSessionRow = typeof diagnosticSessions.$inferInsert;
export type DiagnosticTurnRow = typeof diagnosticTurns.$inferSelect;
export type NewDiagnosticTurnRow = typeof diagnosticTurns.$inferInsert;

export const diagnosticRagCases = pgTable('diagnostic_rag_cases', {
  id: text('id').primaryKey(),
  details: jsonb('details').$type<Omit<RagCaseMatch, 'id' | 'similarity'>>().notNull(),
  embedding: vector('embedding', { dimensions: 64 }).notNull(),
});
