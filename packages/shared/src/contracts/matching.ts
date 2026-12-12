import { z } from 'zod';
import {
  CaseOriginSchema,
  CaseProjectKindSchema,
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
  hasVerifiedSafeDealMetrics: z.boolean().optional(),
});
export type ContractorCaseStudy = z.infer<typeof ContractorCaseStudySchema>;

export const ContractorSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  headline: z.string(),
  organizationType: ContractorOrganizationTypeSchema,
  description: z.string(),
  city: z.string(),
  workFormat: ContractorWorkFormatSchema.optional(),
  competencies: z.array(z.string()),
  services: z.array(z.string()),
  solutionTypes: z.array(z.string()).optional(),
  industries: z.array(z.string()),
  supportedApproaches: z.array(SolutionApproachSchema),
  systemsStack: z.array(z.string()),
  verifiedResultsSummary: z.array(z.string()),
  reputationScore: z.number().min(0).max(5),
  completedPilotsCount: z.number().int().nonnegative(),
  verificationStatus: ContractorVerificationStatusSchema,
  professionalReputation: ProfessionalReputationSummarySchema.optional(),
  transactionalReputation: TransactionalReputationSummarySchema.optional(),
  typicalBudgetRangeLabel: z.string(),
  typicalTimelineLabel: z.string(),
  cases: z.array(ContractorCaseStudySchema),
});
export type ContractorSummary = z.infer<typeof ContractorSummarySchema>;

export const CollaborationProposalStatusSchema = z.enum([
  'sent',
  'viewed',
  'interested',
  'accepted',
  'declined',
]);
export type CollaborationProposalStatus = z.infer<typeof CollaborationProposalStatusSchema>;

export const COLLABORATION_PROPOSAL_STATUS_LABELS: Record<CollaborationProposalStatus, string> = {
  sent: 'Отправлено',
  viewed: 'Просмотрено подрядчиком',
  interested: 'Подрядчик готов обсудить пилот',
  accepted: 'Предложение принято',
  declined: 'Отклонено',
};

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
  customerNote: z.string().nullable(),
  desiredTimeline: DesiredTimelineSchema,
  desiredTimelineLabel: z.string(),
  budgetLabel: z.string(),
  definedBudgetRub: z.number().int().nonnegative().nullable(),
  coverLetter: z.string().nullable(),
  sentAt: z.string(),
  updatedAt: z.string(),
});
export type CollaborationProposal = z.infer<typeof CollaborationProposalSchema>;

export const MatchedContractorItemSchema = z.object({
  contractor: ContractorSummarySchema,
  relevanceScore: z.number().min(0).max(100),
  matchArguments: z.array(z.string()).min(1),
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
  proposals: z.array(CollaborationProposalSchema),
});
export type ProjectMatchingResponse = z.infer<typeof ProjectMatchingResponseSchema>;

export const ContractorProfileDetailResponseSchema = z.object({
  contractor: ContractorSummarySchema,
  matchArguments: z.array(z.string()),
  relevanceScore: z.number().min(0).max(100).nullable(),
});
export type ContractorProfileDetailResponse = z.infer<typeof ContractorProfileDetailResponseSchema>;

export const SendCollaborationProposalsRequestSchema = z.object({
  contractorIds: z.array(z.string().trim().min(1)).min(1).max(10),
  coverLetter: z.string().trim().max(2000).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
});
export type SendCollaborationProposalsRequest = z.infer<
  typeof SendCollaborationProposalsRequestSchema
>;

export const SendCollaborationProposalsResponseSchema = z.object({
  createdProposals: z.array(CollaborationProposalSchema),
  allProposals: z.array(CollaborationProposalSchema),
});
export type SendCollaborationProposalsResponse = z.infer<
  typeof SendCollaborationProposalsResponseSchema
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
});
export type MarketplaceBusinessDisclosure = z.infer<typeof MarketplaceBusinessDisclosureSchema>;

export const MarketplaceOrderStatusSchema = z.enum([
  'open',
  'in_negotiation',
  'contractor_selected',
  'closed',
]);
export type MarketplaceOrderStatus = z.infer<typeof MarketplaceOrderStatusSchema>;

export const MARKETPLACE_ORDER_STATUS_LABELS: Record<MarketplaceOrderStatus, string> = {
  open: 'Открыт для откликов',
  in_negotiation: 'Идут переговоры',
  contractor_selected: 'Исполнитель выбран',
  closed: 'Закрыт',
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
  bidsCount: z.number().int().nonnegative(),
  publishedAt: z.string(),
  updatedAt: z.string(),
});
export type MarketplaceOrder = z.infer<typeof MarketplaceOrderSchema>;

export const PublishMarketplaceOrderRequestSchema = z.object({
  hideCompanyName: z.boolean().default(false),
  hideWebsite: z.boolean().default(false),
  solutionType: z.string().trim().max(140).optional(),
  requiredServices: z.array(z.string().trim().min(1)).optional(),
  technologies: z.array(z.string().trim().min(1)).optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
  definedBudgetRub: z.number().int().nonnegative().nullable().optional(),
  customerNote: z.string().trim().max(2000).nullable().optional(),
});
export type PublishMarketplaceOrderRequest = z.infer<typeof PublishMarketplaceOrderRequestSchema>;

export const MarketplaceOrdersFilterQuerySchema = z.object({
  industry: z.string().optional(),
  solutionType: z.string().optional(),
  service: z.string().optional(),
  technology: z.string().optional(),
  minBudgetRub: z.coerce.number().int().nonnegative().optional(),
  maxBudgetRub: z.coerce.number().int().nonnegative().optional(),
  desiredTimeline: DesiredTimelineSchema.optional(),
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

export const OrderBidStatusSchema = z.enum([
  'sent',
  'under_review',
  'in_discussion',
  'rejected',
  'withdrawn',
  'selected',
  'converted_to_project',
]);
export type OrderBidStatus = z.infer<typeof OrderBidStatusSchema>;

export const ORDER_BID_STATUS_LABELS: Record<OrderBidStatus, string> = {
  sent: 'Отправлен',
  under_review: 'На рассмотрении',
  in_discussion: 'В обсуждении',
  rejected: 'Отклонён',
  withdrawn: 'Отозван исполнителем',
  selected: 'Исполнитель выбран',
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
  proposedCostRub: z.number().int().nonnegative().nullable(),
  costType: OrderBidCostTypeSchema.nullable(),
  proposedTimelineDays: z.number().int().positive().nullable(),
  proposedTimelineLabel: z.string().nullable(),
  coverLetter: z.string().nullable(),
  clarificationQuestions: z.string().nullable(),
  attachedCaseIds: z.array(z.string()),
  status: OrderBidStatusSchema,
  threadId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrderBid = z.infer<typeof OrderBidSchema>;

export const SubmitOrderBidRequestSchema = z.object({
  mode: OrderBidModeSchema,
  proposedCostRub: z.number().int().nonnegative().nullable().optional(),
  costType: OrderBidCostTypeSchema.nullable().optional(),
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
  decision: z.enum(['under_review', 'in_discussion', 'selected', 'rejected']),
  message: z.string().trim().max(2000).optional(),
});
export type CustomerDecideBidRequest = z.infer<typeof CustomerDecideBidRequestSchema>;

export const ListMarketplaceOrdersResponseSchema = z.object({
  orders: z.array(MarketplaceOrderSchema),
  canSubmitBid: z.boolean(),
  bidBlockedReason: z.string().nullable(),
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

export const OrderChatMessageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  senderUserId: z.string(),
  senderRole: z.enum(['customer', 'executor', 'curator']),
  senderName: z.string(),
  body: z.string(),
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

export const SendOrderChatMessageRequestSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});
export type SendOrderChatMessageRequest = z.infer<typeof SendOrderChatMessageRequestSchema>;

export const CustomerProjectMarketplaceStateSchema = z.object({
  order: MarketplaceOrderSchema.nullable(),
  bids: z.array(OrderBidSchema),
  threads: z.array(OrderChatThreadSchema),
});
export type CustomerProjectMarketplaceState = z.infer<typeof CustomerProjectMarketplaceStateSchema>;
