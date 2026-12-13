import { z } from 'zod';
import {
  CaseOriginSchema,
  CaseProjectKindSchema,
  ContractorAchievementSchema,
  ContractorOrganizationFormatSchema,
  ContractorWorkFormatSchema,
  ProfessionalReputationSummarySchema,
  TransactionalReliabilityLevelSchema,
  TransactionalReputationSummarySchema,
} from './contractor';
import {
  DesiredTimelineSchema,
  EstimatedBudgetRangeSchema,
  SolutionApproachSchema,
  TechnicalSpecificationSchema,
  TechnicalSpecSectionSchema,
} from './diagnostic';
import {
  CoreMatcherCandidateAnalyticsSchema,
  CoreMatcherCaseMetaSchema,
  CoreMatcherContractorMetaSchema,
} from './matching-v2';
import {
  CaseCompletionStatusSchema,
  CompetencyEvidenceItemSchema,
  ContractorAvailabilityInfoSchema,
  ManualInviteCompatibilityResponseSchema,
  MatchingCandidateCategorySchema,
  MatchingCandidateSchema,
  MatchingEvidenceItemSchema,
  MatchingExplanationItemSchema,
  MatchingRunSchema,
  PublicPortfolioCaseDetailSchema,
  PublicRiskWarningSchema,
  ReputationSnapshotSchema,
  VerifiedImplementationMetricPublicSchema,
} from './reputation-matching';

export const ContractorVerificationStatusSchema = z.enum([
  'verified_company',
  'verified_specialist',
  'mentor_curated_team',
]);
export type ContractorVerificationStatus = z.infer<typeof ContractorVerificationStatusSchema>;

export const CONTRACTOR_VERIFICATION_LABELS: Record<ContractorVerificationStatus, string> = {
  verified_company: 'Проверенная ИТ-компания',
  verified_specialist: 'Подтверждённый специалист',
  mentor_curated_team: 'Команда с куратором (безопасный пилот)',
};

export const ContractorOrganizationTypeSchema = z.enum(['studio', 'specialist', 'mentor_team']);
export type ContractorOrganizationType = z.infer<typeof ContractorOrganizationTypeSchema>;

export const CONTRACTOR_ORGANIZATION_LABELS: Record<ContractorOrganizationType, string> = {
  studio: 'ИТ-интегратор / студия',
  specialist: 'Профильный инженер',
  mentor_team: 'Проектная команда с наставником',
};

export const ContractorCaseStudySchema = z.object({
  id: z.string(),
  title: z.string(),
  clientIndustry: z.string(),
  problemSolved: z.string(),
  solutionDelivered: z.string(),
  verifiedResultKpi: z.string(),
  approach: SolutionApproachSchema,
  usedAi: z.boolean(),
  systemsInvolved: z.array(z.string()),
  timelineLabel: z.string(),
  budgetLabel: z.string(),
  projectKind: CaseProjectKindSchema.optional(),
  origin: CaseOriginSchema.optional(),
  isNda: z.boolean().optional(),
  contractorRole: z.string().optional(),
  personalContribution: z.string().optional(),
  businessProcesses: z.array(z.string()).optional(),
  servicesProvided: z.array(z.string()).optional(),
  solutionTypes: z.array(z.string()).optional(),
  completionStatus: CaseCompletionStatusSchema.optional(),
  verificationLevel: z.enum(['verified', 'partially_verified', 'declared']).optional(),
  verifiedFacts: z.array(z.string()).optional(),
  hasVerifiedSafeDealMetrics: z.boolean().optional(),
  verifiedImplementationResults: z.array(VerifiedImplementationMetricPublicSchema).optional(),
  matcherCaseMeta: CoreMatcherCaseMetaSchema.optional(),
});
export type ContractorCaseStudy = z.infer<typeof ContractorCaseStudySchema>;

export const ContractorSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  headline: z.string(),
  organizationType: ContractorOrganizationTypeSchema,
  organizationFormat: ContractorOrganizationFormatSchema.optional(),
  description: z.string(),
  city: z.string(),
  workFormat: ContractorWorkFormatSchema.optional(),
  competencies: z.array(z.string()),
  services: z.array(z.string()),
  solutionTypes: z.array(z.string()).optional(),
  industries: z.array(z.string()),
  businessProcesses: z.array(z.string()).optional(),
  supportedApproaches: z.array(SolutionApproachSchema),
  systemsStack: z.array(z.string()),
  verifiedResultsSummary: z.array(z.string()),
  reputationScore: z.number().min(0).max(5),
  completedPilotsCount: z.number().int().nonnegative(),
  verificationStatus: ContractorVerificationStatusSchema,
  professionalReputation: ProfessionalReputationSummarySchema.optional(),
  transactionalReputation: TransactionalReputationSummarySchema.optional(),
  reputationSnapshot: ReputationSnapshotSchema.optional(),
  confirmedCompetencies: z.array(CompetencyEvidenceItemSchema).optional(),
  declaredCompetencies: z.array(CompetencyEvidenceItemSchema).optional(),
  availability: ContractorAvailabilityInfoSchema.optional(),
  minBudgetRub: z.number().int().nonnegative().nullable().optional(),
  teamSize: z.number().int().positive().nullable().optional(),
  website: z.string().nullable().optional(),
  githubUrl: z.string().nullable().optional(),
  publicAchievements: z.array(ContractorAchievementSchema).optional(),
  isDemoSyntheticData: z.boolean().optional(),
  typicalBudgetRangeLabel: z.string(),
  typicalTimelineLabel: z.string(),
  matcherProfileMeta: CoreMatcherContractorMetaSchema.optional(),
  cases: z.array(ContractorCaseStudySchema),
});
export type ContractorSummary = z.infer<typeof ContractorSummarySchema>;

export const CollaborationProposalStatusSchema = z.enum([
  'sent',
  'viewed',
  'interested',
  'accepted',
  'declined',
  'withdrawn',
  'other_contractor_selected',
]);
export type CollaborationProposalStatus = z.infer<typeof CollaborationProposalStatusSchema>;

export const COLLABORATION_PROPOSAL_STATUS_LABELS: Record<CollaborationProposalStatus, string> = {
  sent: 'Отправлено',
  viewed: 'Просмотрено подрядчиком',
  interested: 'Подрядчик готов обсудить пилот',
  accepted: 'Предложение принято',
  declined: 'Отклонено',
  withdrawn: 'Отозвано заказчиком',
  other_contractor_selected: 'Выбран другой исполнитель',
};

export const AllowedDealFormatSchema = z.enum(['any', 'safe_deal_only']);
export type AllowedDealFormat = z.infer<typeof AllowedDealFormatSchema>;

export const ALLOWED_DEAL_FORMAT_LABELS: Record<AllowedDealFormat, string> = {
  any: 'Любой формат сотрудничества',
  safe_deal_only: 'Только безопасная сделка',
};

export const FullTzAccessModeSchema = z.enum(['brief_only_until_granted', 'public_on_marketplace']);
export type FullTzAccessMode = z.infer<typeof FullTzAccessModeSchema>;

export const FULL_TZ_ACCESS_MODE_LABELS: Record<FullTzAccessMode, string> = {
  brief_only_until_granted: 'Краткий бриф на бирже, полное ТЗ — по разрешению заказчика',
  public_on_marketplace: 'Разрешить просмотр полного ТЗ всем на бирже',
};

export const OrderBudgetModeSchema = z.enum(['exact', 'range', 'negotiable']);
export type OrderBudgetMode = z.infer<typeof OrderBudgetModeSchema>;

export const ORDER_BUDGET_MODE_LABELS: Record<OrderBudgetMode, string> = {
  exact: 'Точная сумма',
  range: 'Диапазон бюджета',
  negotiable: 'Обсуждается',
};

export const OrderTimelineModeSchema = z.enum([
  'preset',
  'target_date',
  'duration_days',
  'negotiable',
]);
export type OrderTimelineMode = z.infer<typeof OrderTimelineModeSchema>;

export const ORDER_TIMELINE_MODE_LABELS: Record<OrderTimelineMode, string> = {
  preset: 'Ориентир по диагностике',
  target_date: 'Конкретная дата',
  duration_days: 'Продолжительность в днях',
  negotiable: 'Обсуждается',
};

export const OrderPublicationLifecycleSchema = z.enum(['draft', 'published', 'paused', 'closed']);
export type OrderPublicationLifecycle = z.infer<typeof OrderPublicationLifecycleSchema>;

export const ORDER_PUBLICATION_LIFECYCLE_LABELS: Record<OrderPublicationLifecycle, string> = {
  draft: 'Черновик',
  published: 'Опубликована',
  paused: 'Приостановлена',
  closed: 'Закрыта',
};

export const ProjectShortBriefSchema = z.object({
  industry: z.string(),
  anonymizedBusinessContext: z.string(),
  problemSummary: z.string(),
  solutionType: z.string(),
  keyRequirements: z.array(z.string()),
  budgetSummary: z.string(),
  timelineSummary: z.string(),
  technologies: z.array(z.string()),
});
export type ProjectShortBrief = z.infer<typeof ProjectShortBriefSchema>;

export const CollaborationProposalTzSnapshotSchema = z.object({
  title: z.string(),
  version: z.number().int().positive(),
  executiveSummary: z.string(),
  sections: z.array(TechnicalSpecSectionSchema),
});
export type CollaborationProposalTzSnapshot = z.infer<typeof CollaborationProposalTzSnapshotSchema>;

export const CollaborationProposalSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  contractorId: z.string(),
  contractorName: z.string(),
  contractorHeadline: z.string(),
  contractorVerificationStatus: ContractorVerificationStatusSchema,
  status: CollaborationProposalStatusSchema,
  approvedTzSnapshot: CollaborationProposalTzSnapshotSchema,
  statusHistory: z
    .array(
      z.object({
        status: CollaborationProposalStatusSchema,
        at: z.string(),
        tzVersion: z.number().int().positive(),
      }),
    )
    .optional(),
  customerNote: z.string().nullable(),
  desiredTimeline: DesiredTimelineSchema,
  desiredTimelineLabel: z.string(),
  budgetLabel: z.string(),
  definedBudgetRub: z.number().int().nonnegative().nullable(),
  coverLetter: z.string().nullable(),
  allowedDealFormat: AllowedDealFormatSchema.optional(),
  grantFullTzAccess: z.boolean().optional(),
  terminationReason: z.string().nullable().optional(),
  sentAt: z.string(),
  updatedAt: z.string(),
});
export type CollaborationProposal = z.infer<typeof CollaborationProposalSchema>;

export const MatchedContractorItemSchema = z.object({
  contractor: ContractorSummarySchema,
  relevanceScore: z.number().min(0).max(100),
  category: MatchingCandidateCategorySchema.optional(),
  rankPosition: z.number().int().positive().nullable().optional(),
  matchArguments: z.array(z.string()).min(1),
  explanations: z.array(MatchingExplanationItemSchema).optional(),
  evidence: z.array(MatchingEvidenceItemSchema).optional(),
  missingInformation: z.array(z.string()).optional(),
  riskWarnings: z.array(PublicRiskWarningSchema).optional(),
  hasRiskWarningSeparation: z.boolean().optional(),
  budgetNeedsClarification: z.boolean().optional(),
  coreMatcherAnalytics: CoreMatcherCandidateAnalyticsSchema.optional(),
  relevantCases: z.array(ContractorCaseStudySchema),
  existingProposalId: z.string().uuid().nullable(),
  existingProposalStatus: CollaborationProposalStatusSchema.nullable(),
});
export type MatchedContractorItem = z.infer<typeof MatchedContractorItemSchema>;

export const ProjectMatchingResponseSchema = z.object({
  sessionId: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  projectTitle: z.string(),
  approvedTz: TechnicalSpecificationSchema,
  customerNote: z.string().nullable(),
  desiredTimeline: DesiredTimelineSchema,
  estimatedBudgetRange: EstimatedBudgetRangeSchema,
  definedBudgetRub: z.number().int().nonnegative().nullable(),
  recommendedContractors: z.array(MatchedContractorItemSchema),
  latestMatchingRun: MatchingRunSchema.optional(),
  topRecommendations: z.array(MatchedContractorItemSchema).optional(),
  otherSuitableCandidates: z.array(MatchedContractorItemSchema).optional(),
  conditionalCandidates: z.array(MatchedContractorItemSchema).optional(),
  riskSeparatedCandidates: z.array(MatchedContractorItemSchema).optional(),
  proposals: z.array(CollaborationProposalSchema),
});
export type ProjectMatchingResponse = z.infer<typeof ProjectMatchingResponseSchema>;

export const ContractorProfileDetailResponseSchema = z.object({
  contractor: ContractorSummarySchema,
  matchArguments: z.array(z.string()),
  relevanceScore: z.number().min(0).max(100).nullable(),
  reputationSnapshot: ReputationSnapshotSchema.optional(),
  projectCandidate: MatchingCandidateSchema.nullable().optional(),
  compatibility: ManualInviteCompatibilityResponseSchema.nullable().optional(),
});
export type ContractorProfileDetailResponse = z.infer<typeof ContractorProfileDetailResponseSchema>;

export const SendCollaborationProposalsRequestSchema = z.object({
  contractorIds: z.array(z.string().trim().min(1)).min(1).max(10),
  tzVersion: z.number().int().positive().optional(),
  tzSnapshot: CollaborationProposalTzSnapshotSchema.optional(),
  notes: z.string().trim().max(2000).optional(),
  coverLetter: z.string().trim().max(2000).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
  allowedDealFormat: AllowedDealFormatSchema.optional(),
  grantFullTzAccess: z.boolean().optional(),
});
export type SendCollaborationProposalsRequest = z.infer<
  typeof SendCollaborationProposalsRequestSchema
>;

export const WithdrawCollaborationProposalRequestSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});
export type WithdrawCollaborationProposalRequest = z.infer<
  typeof WithdrawCollaborationProposalRequestSchema
>;

export const GrantFullTzAccessRequestSchema = z.object({
  contractorId: z.string().trim().min(1),
  granted: z.boolean(),
});
export type GrantFullTzAccessRequest = z.infer<typeof GrantFullTzAccessRequestSchema>;

export const CatalogueSortBySchema = z.enum(['relevance', 'neutral_rotation', 'name']);
export type CatalogueSortBy = z.infer<typeof CatalogueSortBySchema>;

export const CATALOGUE_SORT_BY_LABELS: Record<CatalogueSortBy, string> = {
  relevance: 'По релевантности запросу',
  neutral_rotation: 'Стандартная нейтральная ротация',
  name: 'По названию (А–Я)',
};

const OptionalBoolQueryParam = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((val) => val === true || val === 'true')
  .optional();

export const ContractorCatalogueQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  industry: z.string().trim().max(160).optional(),
  industries: z.string().trim().max(800).optional(),
  service: z.string().trim().max(160).optional(),
  services: z.string().trim().max(800).optional(),
  solutionType: z.string().trim().max(160).optional(),
  solutionTypes: z.string().trim().max(800).optional(),
  technology: z.string().trim().max(160).optional(),
  technologies: z.string().trim().max(800).optional(),
  businessProcesses: z.string().trim().max(800).optional(),
  organizationFormats: z.string().trim().max(200).optional(),
  availabilityStatuses: z.string().trim().max(200).optional(),
  city: z.string().trim().max(120).optional(),
  workFormat: ContractorWorkFormatSchema.optional(),
  projectBudgetRub: z.coerce.number().int().nonnegative().optional(),
  hasVerifiedCases: OptionalBoolQueryParam,
  hasSafeDeals: OptionalBoolQueryParam,
  hasVerifiedMetrics: OptionalBoolQueryParam,
  sortBy: CatalogueSortBySchema.optional(),
  rotationSeed: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  sessionId: z.string().uuid().optional(),
  skill: z.string().trim().max(160).optional(),
  weeks: z.coerce.number().int().positive().optional(),
  favoriteOnly: OptionalBoolQueryParam,
});
export type ContractorCatalogueQuery = z.infer<typeof ContractorCatalogueQuerySchema>;

export const ListContractorCatalogueResponseSchema = z.object({
  contractors: z.array(MatchedContractorItemSchema),
  totalCount: z.number().int().nonnegative().optional(),
  rotationSeed: z.string().optional(),
  appliedSortBy: CatalogueSortBySchema.optional(),
});
export type ListContractorCatalogueResponse = z.infer<typeof ListContractorCatalogueResponseSchema>;

export const TriggerProjectMatchingRequestSchema = z.object({
  forceRecalculate: z.boolean().optional(),
  rotationSeed: z.string().trim().max(120).optional(),
});
export type TriggerProjectMatchingRequest = z.infer<typeof TriggerProjectMatchingRequestSchema>;

export const MatchingRunDetailResponseSchema = z.object({
  run: MatchingRunSchema,
  candidates: z.array(MatchingCandidateSchema),
  topRecommendations: z.array(MatchedContractorItemSchema),
  otherSuitableCandidates: z.array(MatchedContractorItemSchema),
  conditionalCandidates: z.array(MatchedContractorItemSchema),
  riskSeparatedCandidates: z.array(MatchedContractorItemSchema),
});
export type MatchingRunDetailResponse = z.infer<typeof MatchingRunDetailResponseSchema>;

export const ListPublicContractorCasesResponseSchema = z.object({
  contractorId: z.string(),
  contractorName: z.string(),
  cases: z.array(PublicPortfolioCaseDetailSchema),
});
export type ListPublicContractorCasesResponse = z.infer<
  typeof ListPublicContractorCasesResponseSchema
>;

export const SendCollaborationProposalsResponseSchema = z.object({
  createdProposals: z.array(CollaborationProposalSchema),
  allProposals: z.array(CollaborationProposalSchema),
  failed: z
    .array(z.object({ contractorId: z.string(), code: z.string(), message: z.string() }))
    .optional(),
});
export type SendCollaborationProposalsResponse = z.infer<
  typeof SendCollaborationProposalsResponseSchema
>;

export const LaunchFastTrackCollaborationRequestSchema = z.object({
  contractorId: z.string().trim().min(1).optional(),
  coverLetter: z.string().trim().max(2000).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
  allowedDealFormat: AllowedDealFormatSchema.optional(),
  grantFullTzAccess: z.boolean().optional(),
});
export type LaunchFastTrackCollaborationRequest = z.infer<
  typeof LaunchFastTrackCollaborationRequestSchema
>;

export const LaunchFastTrackCollaborationResponseSchema = z.object({
  proposal: CollaborationProposalSchema,
  threadId: z.string(),
  contractorId: z.string(),
  sessionId: z.string().uuid(),
});
export type LaunchFastTrackCollaborationResponse = z.infer<
  typeof LaunchFastTrackCollaborationResponseSchema
>;

export const ListCollaborationProposalsResponseSchema = z.object({
  proposals: z.array(CollaborationProposalSchema),
});
export type ListCollaborationProposalsResponse = z.infer<
  typeof ListCollaborationProposalsResponseSchema
>;

/**
 * Order Board (Биржа заказов), Contractor Bids (Отклики) & Order-Bound Negotiations (Sections 25–28).
 */
export const MarketplaceBusinessDisclosureSchema = z.object({
  hideCompanyName: z.boolean(),
  hideWebsite: z.boolean(),
  publicCompanyLabel: z.string(),
  allowTechnologiesDisclosure: z.boolean().optional(),
  fullTzAccessMode: FullTzAccessModeSchema.optional(),
  grantedContractorIds: z.array(z.string()).optional(),
});
export type MarketplaceBusinessDisclosure = z.infer<typeof MarketplaceBusinessDisclosureSchema>;

export const MarketplaceOrderStatusSchema = z.enum([
  'open',
  'in_negotiation',
  'contractor_selected',
  'closed',
  'draft',
  'paused',
]);
export type MarketplaceOrderStatus = z.infer<typeof MarketplaceOrderStatusSchema>;

export const MARKETPLACE_ORDER_STATUS_LABELS: Record<MarketplaceOrderStatus, string> = {
  open: 'Открыт для откликов',
  in_negotiation: 'Идут переговоры',
  contractor_selected: 'Исполнитель выбран',
  closed: 'Закрыт',
  draft: 'Черновик публикации',
  paused: 'Публикация приостановлена',
};

export const MarketplaceOrderSchema = z.object({
  id: z.string(),
  sessionId: z.string().uuid(),
  businessProfileId: z.string().uuid(),
  businessRequestId: z.string().uuid(),
  createdByUserId: z.string().uuid(),
  title: z.string(),
  publicCompanyLabel: z.string(),
  companyWebsite: z.string().nullable(),
  industry: z.string(),
  businessProblem: z.string(),
  proposedSolutionSummary: z.string(),
  recommendedApproach: SolutionApproachSchema,
  isAiNeeded: z.boolean(),
  solutionType: z.string(),
  requiredServices: z.array(z.string()),
  technologies: z.array(z.string()),
  approvedTzSnapshot: CollaborationProposalTzSnapshotSchema,
  customerNote: z.string().nullable(),
  desiredTimeline: DesiredTimelineSchema,
  desiredTimelineLabel: z.string(),
  budgetLabel: z.string(),
  definedBudgetRub: z.number().int().nonnegative().nullable(),
  estimatedBudgetRange: EstimatedBudgetRangeSchema,
  disclosure: MarketplaceBusinessDisclosureSchema,
  status: MarketplaceOrderStatusSchema,
  publicationLifecycle: OrderPublicationLifecycleSchema.optional(),
  allowedDealFormat: AllowedDealFormatSchema.optional(),
  budgetMode: OrderBudgetModeSchema.optional(),
  budgetMinRub: z.number().int().nonnegative().nullable().optional(),
  budgetMaxRub: z.number().int().nonnegative().nullable().optional(),
  budgetConfirmed: z.boolean().optional(),
  timelineMode: OrderTimelineModeSchema.optional(),
  targetDeadlineDate: z.string().nullable().optional(),
  durationDays: z.number().int().positive().nullable().optional(),
  timelineConfirmed: z.boolean().optional(),
  shortBrief: ProjectShortBriefSchema.optional(),
  hasFullTzAccess: z.boolean().optional(),
  attachedDocumentIds: z.array(z.string()).optional(),
  requiresCurrentTz: z.boolean().optional(),
  tzApprovedAt: z.string().nullable().optional(),
  bidsCount: z.number().int().nonnegative(),
  publishedAt: z.string(),
  updatedAt: z.string(),
});
export type MarketplaceOrder = z.infer<typeof MarketplaceOrderSchema>;

export const PublishMarketplaceOrderRequestSchema = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  hideCompanyName: z.boolean().default(false),
  hideWebsite: z.boolean().default(false),
  allowTechnologiesDisclosure: z.boolean().optional(),
  fullTzAccessMode: FullTzAccessModeSchema.optional(),
  allowedDealFormat: AllowedDealFormatSchema.optional(),
  budgetMode: OrderBudgetModeSchema.optional(),
  budgetMinRub: z.number().int().nonnegative().nullable().optional(),
  budgetMaxRub: z.number().int().nonnegative().nullable().optional(),
  budgetConfirmed: z.boolean().optional(),
  timelineMode: OrderTimelineModeSchema.optional(),
  targetDeadlineDate: z.string().trim().max(40).nullable().optional(),
  durationDays: z.number().int().positive().nullable().optional(),
  timelineConfirmed: z.boolean().optional(),
  attachedDocumentIds: z.array(z.string().trim().min(1)).max(10).optional(),
  saveAsDraft: z.boolean().optional(),
  solutionType: z.string().trim().max(140).optional(),
  requiredServices: z.array(z.string().trim().min(1)).optional(),
  technologies: z.array(z.string().trim().min(1)).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
  customerNote: z.string().trim().max(2000).nullable().optional(),
});
export type PublishMarketplaceOrderRequest = z.infer<typeof PublishMarketplaceOrderRequestSchema>;

export const UpdateMarketplaceOrderLifecycleRequestSchema = z.object({
  action: z.enum(['publish', 'pause', 'resume', 'close']),
  reason: z.string().trim().max(1000).optional(),
});
export type UpdateMarketplaceOrderLifecycleRequest = z.infer<
  typeof UpdateMarketplaceOrderLifecycleRequestSchema
>;

export const MarketplaceOrdersFilterQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  industry: z.string().optional(),
  solutionType: z.string().optional(),
  service: z.string().optional(),
  technology: z.string().optional(),
  minBudgetRub: z.coerce.number().int().nonnegative().optional(),
  maxBudgetRub: z.coerce.number().int().nonnegative().optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  allowedDealFormat: AllowedDealFormatSchema.optional(),
  publishedWithinDays: z.coerce.number().int().positive().optional(),
});
export type MarketplaceOrdersFilterQuery = z.infer<typeof MarketplaceOrdersFilterQuerySchema>;

export const OrderBidModeSchema = z.enum(['estimate', 'clarify_before_estimate']);
export type OrderBidMode = z.infer<typeof OrderBidModeSchema>;

export const OrderBidCostTypeSchema = z.enum(['fixed', 'preliminary']);
export type OrderBidCostType = z.infer<typeof OrderBidCostTypeSchema>;

export const ORDER_BID_COST_TYPE_LABELS: Record<OrderBidCostType, string> = {
  fixed: 'Фиксированная стоимость',
  preliminary: 'Предварительная оценка',
};

export const OrderBidPriceOptionSchema = z.enum(['exact', 'range', 'negotiable']);
export type OrderBidPriceOption = z.infer<typeof OrderBidPriceOptionSchema>;

export const ORDER_BID_PRICE_OPTION_LABELS: Record<OrderBidPriceOption, string> = {
  exact: 'Точная сумма',
  range: 'Диапазон стоимости',
  negotiable: 'Требуется обсуждение',
};

export const OrderBidTimelineOptionSchema = z.enum(['days', 'negotiable']);
export type OrderBidTimelineOption = z.infer<typeof OrderBidTimelineOptionSchema>;

export const ORDER_BID_TIMELINE_OPTION_LABELS: Record<OrderBidTimelineOption, string> = {
  days: 'Количество дней',
  negotiable: 'Требуется обсуждение',
};

export const OrderBidStatusSchema = z.enum([
  'sent',
  'under_review',
  'in_discussion',
  'rejected',
  'withdrawn',
  'selected',
  'other_contractor_selected',
  'converted_to_project',
]);
export type OrderBidStatus = z.infer<typeof OrderBidStatusSchema>;

export const ORDER_BID_STATUS_LABELS: Record<OrderBidStatus, string> = {
  sent: 'Отправлен',
  under_review: 'На рассмотрении',
  in_discussion: 'Обсуждается',
  rejected: 'Отклонён',
  withdrawn: 'Отозван исполнителем',
  selected: 'Исполнитель выбран',
  other_contractor_selected: 'Выбран другой исполнитель',
  converted_to_project: 'Перешёл в проект',
};

export const OrderBidSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  sessionId: z.string().uuid(),
  orderTitle: z.string(),
  contractorId: z.string(),
  contractorOwnerUserId: z.string().nullable(),
  contractorName: z.string(),
  contractorHeadline: z.string(),
  contractorVerificationStatus: ContractorVerificationStatusSchema,
  transactionalReliabilityLevel: TransactionalReliabilityLevelSchema,
  mode: OrderBidModeSchema,
  priceOption: OrderBidPriceOptionSchema.optional(),
  proposedCostRub: z.number().int().nonnegative().nullable(),
  proposedCostMinRub: z.number().int().nonnegative().nullable().optional(),
  proposedCostMaxRub: z.number().int().nonnegative().nullable().optional(),
  costType: OrderBidCostTypeSchema.nullable(),
  timelineOption: OrderBidTimelineOptionSchema.optional(),
  proposedTimelineDays: z.number().int().positive().nullable(),
  proposedTimelineLabel: z.string().nullable(),
  coverLetter: z.string().nullable(),
  clarificationQuestions: z.string().nullable(),
  attachedCaseIds: z.array(z.string()),
  status: OrderBidStatusSchema,
  tzVersion: z.number().int().positive().optional(),
  statusHistory: z
    .array(
      z.object({
        status: OrderBidStatusSchema,
        at: z.string(),
        tzVersion: z.number().int().positive().optional(),
        coverLetter: z.string().nullable(),
        proposedCostRub: z.number().nullable(),
        proposedCostMinRub: z.number().nullable().optional(),
        proposedCostMaxRub: z.number().nullable().optional(),
        proposedTimelineDays: z.number().nullable(),
        attachedCaseIds: z.array(z.string()),
      }),
    )
    .optional(),
  terminationReason: z.string().nullable().optional(),
  threadId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrderBid = z.infer<typeof OrderBidSchema>;

export const SubmitOrderBidRequestSchema = z.object({
  mode: OrderBidModeSchema,
  priceOption: OrderBidPriceOptionSchema.optional(),
  proposedCostRub: z.number().int().nonnegative().nullable().optional(),
  proposedCostMinRub: z.number().int().nonnegative().nullable().optional(),
  proposedCostMaxRub: z.number().int().nonnegative().nullable().optional(),
  costType: OrderBidCostTypeSchema.nullable().optional(),
  timelineOption: OrderBidTimelineOptionSchema.optional(),
  proposedTimelineDays: z.number().int().positive().nullable().optional(),
  proposedTimelineLabel: z.string().trim().max(120).nullable().optional(),
  coverLetter: z.string().trim().max(2500).nullable().optional(),
  clarificationQuestions: z.string().trim().max(2500).nullable().optional(),
  attachedCaseIds: z.array(z.string().trim().min(1)).max(5).default([]),
});
export type SubmitOrderBidRequest = z.infer<typeof SubmitOrderBidRequestSchema>;

export const UpdateOrderBidEstimateRequestSchema = z.object({
  proposedCostRub: z.number().int().nonnegative(),
  costType: OrderBidCostTypeSchema,
  proposedTimelineDays: z.number().int().positive().nullable().optional(),
  proposedTimelineLabel: z.string().trim().min(2).max(120),
  coverLetter: z.string().trim().max(2500).nullable().optional(),
});
export type UpdateOrderBidEstimateRequest = z.infer<typeof UpdateOrderBidEstimateRequestSchema>;

export const CustomerDecideBidRequestSchema = z.object({
  decision: z.enum(['under_review', 'in_review', 'in_discussion', 'selected', 'rejected']),
  message: z.string().trim().max(2000).optional(),
  reason: z.string().trim().max(1000).optional(),
});
export type CustomerDecideBidRequest = z.infer<typeof CustomerDecideBidRequestSchema>;

export const DemoResponseQuotaSchema = z.object({
  totalSlots: z.number().int().nonnegative(),
  usedSlots: z.number().int().nonnegative(),
  remainingSlots: z.number().int().nonnegative(),
  tariffLabel: z.string(),
});
export type DemoResponseQuota = z.infer<typeof DemoResponseQuotaSchema>;

export const ListMarketplaceOrdersResponseSchema = z.object({
  orders: z.array(MarketplaceOrderSchema),
  canSubmitBid: z.boolean(),
  bidBlockedReason: z.string().nullable(),
  demoResponseQuota: DemoResponseQuotaSchema.optional(),
});
export type ListMarketplaceOrdersResponse = z.infer<typeof ListMarketplaceOrdersResponseSchema>;

export const ListMyBidsResponseSchema = z.object({
  bids: z.array(OrderBidSchema),
});
export type ListMyBidsResponse = z.infer<typeof ListMyBidsResponseSchema>;

export const ExecutorProposalInboxItemSchema = z.object({
  proposal: CollaborationProposalSchema,
  publicCompanyLabel: z.string(),
  industry: z.string(),
  businessProblem: z.string(),
  proposedCostRub: z.number().int().nonnegative().nullable(),
  proposedTimelineLabel: z.string().nullable(),
  contractorResponseNote: z.string().nullable(),
  threadId: z.string(),
});
export type ExecutorProposalInboxItem = z.infer<typeof ExecutorProposalInboxItemSchema>;

export const ListExecutorProposalsResponseSchema = z.object({
  proposals: z.array(ExecutorProposalInboxItemSchema),
});
export type ListExecutorProposalsResponse = z.infer<typeof ListExecutorProposalsResponseSchema>;

export const RespondCollaborationProposalRequestSchema = z.object({
  action: z.enum(['discuss', 'counter_offer', 'decline']),
  message: z.string().trim().max(2500).optional(),
  reason: z.string().trim().max(1000).optional(),
  proposedCostRub: z.number().int().nonnegative().nullable().optional(),
  proposedTimelineLabel: z.string().trim().max(120).nullable().optional(),
});
export type RespondCollaborationProposalRequest = z.infer<
  typeof RespondCollaborationProposalRequestSchema
>;

export const NegotiationContextKindSchema = z.enum([
  'marketplace_bid',
  'collaboration_proposal',
  'deal',
]);
export type NegotiationContextKind = z.infer<typeof NegotiationContextKindSchema>;

export const ChatAttachmentSchema = z.object({
  id: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(200),
  size: z
    .number()
    .int()
    .positive()
    .max(10 * 1024 * 1024),
});
export type ChatAttachment = z.infer<typeof ChatAttachmentSchema>;

export const OrderChatMessageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  senderUserId: z.string(),
  senderRole: z.enum(['customer', 'executor', 'curator', 'system']),
  senderName: z.string(),
  body: z.string(),
  isSystem: z.boolean().optional(),
  attachmentNames: z.array(z.string()).optional(),
  attachment: ChatAttachmentSchema.optional(),
  createdAt: z.string(),
});
export type OrderChatMessage = z.infer<typeof OrderChatMessageSchema>;

export const OrderChatThreadSchema = z.object({
  id: z.string(),
  sessionId: z.string().uuid(),
  orderId: z.string().nullable(),
  proposalId: z.string().nullable(),
  bidId: z.string().nullable(),
  dealId: z.string().nullable(),
  projectTitle: z.string(),
  customerUserId: z.string(),
  customerDisplayLabel: z.string(),
  contractorId: z.string(),
  contractorName: z.string(),
  contextKind: NegotiationContextKindSchema,
  messages: z.array(OrderChatMessageSchema),
  updatedAt: z.string(),
});
export type OrderChatThread = z.infer<typeof OrderChatThreadSchema>;

export const ListOrderChatThreadsResponseSchema = z.object({
  threads: z.array(OrderChatThreadSchema),
});
export type ListOrderChatThreadsResponse = z.infer<typeof ListOrderChatThreadsResponseSchema>;

export const SendOrderChatMessageRequestSchema = z
  .object({
    body: z.string().trim().max(4000).default(''),
    attachment: ChatAttachmentSchema.optional(),
    attachmentNames: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
  })
  .refine(
    (message) =>
      message.body.length > 0 || Boolean(message.attachment || message.attachmentNames?.length),
  );
export type SendOrderChatMessageRequest = z.infer<typeof SendOrderChatMessageRequestSchema>;

export const CustomerProjectMarketplaceStateSchema = z.object({
  order: MarketplaceOrderSchema.nullable(),
  bids: z.array(OrderBidSchema),
  threads: z.array(OrderChatThreadSchema),
});
export type CustomerProjectMarketplaceState = z.infer<typeof CustomerProjectMarketplaceStateSchema>;

export const RecommendationQuerySchema = z.object({ withHistory: OptionalBoolQueryParam });
export const CustomerRecommendationSchema = z.object({
  id: z.string(),
  name: z.string(),
  about: z.string(),
  level: z.string(),
  directions: z.array(z.string()),
  technologies: z.array(z.string()),
  skills: z.array(z.string()),
  details: z.string(),
  profile: ContractorSummarySchema,
  verified: z.boolean(),
  compatibility: z.number().min(0).max(100),
  score: z.number().min(0).max(100),
  baseRank: z.number().int().positive(),
  historyRank: z.number().int().positive(),
  historyAdjustment: z.number().int(),
  reasons: z.array(z.string()),
  verifiedCases: z.array(
    ContractorCaseStudySchema.extend({
      summary: z.string(),
      outcome: z.string(),
      demo: z.boolean(),
    }),
  ),
  results: z.array(
    VerifiedImplementationMetricPublicSchema.extend({
      title: z.string(),
      summary: z.string(),
      outcome: z.string(),
      delivery: z.string(),
      impact: z.number().int().min(-1).max(1),
      verified: z.boolean(),
      demo: z.boolean(),
    }),
  ),
  demo: z.boolean(),
  quoteEstimate: z
    .object({ price: z.number().nonnegative(), weeks: z.number().positive() })
    .optional(),
  industry: z.string().nullable(),
  kind: z.string().nullable(),
});
// Examples have no contractor ID and cannot be used as proposal recipients.
export const MATCHING_EXAMPLES = [
  { key: 'contour', name: 'Команда по CRM' },
  { key: 'metric', name: 'Команда по аналитике' },
  { key: 'studio', name: 'Команда веб-разработки' },
] as const;

export const CustomerRecommendationsSchema = z.object({
  withHistory: z.boolean(),
  tzVersion: z.number().int().positive(),
  contractors: z.array(CustomerRecommendationSchema),
  examples: z
    .array(
      z.object({
        key: z.enum(MATCHING_EXAMPLES.map(({ key }) => key)),
        name: z.string(),
      }),
    )
    .optional(),
});

export const CustomerNotificationSchema = z.object({
  id: z.string(),
  kind: z.enum(['invitation', 'reply', 'chat', 'agreement', 'deal', 'result']),
  sessionId: z.string().uuid(),
  threadId: z.string().nullable(),
  contractorId: z.string().nullable(),
  title: z.string(),
  detail: z.string(),
  createdAt: z.string(),
  read: z.boolean(),
});
export type CustomerNotification = z.infer<typeof CustomerNotificationSchema>;
export const CustomerNotificationsSchema = z.object({
  notifications: z.array(CustomerNotificationSchema),
  unreadCount: z.number().int().nonnegative(),
  notificationsMuted: z.boolean(),
});
export const ReadCustomerNotificationsSchema = z.object({
  ids: z.array(z.string().min(1).max(160)).min(1).max(500),
});
