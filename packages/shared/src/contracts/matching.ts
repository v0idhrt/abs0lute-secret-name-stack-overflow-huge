import { z } from 'zod';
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
});
export type ContractorCaseStudy = z.infer<typeof ContractorCaseStudySchema>;

export const ContractorSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  headline: z.string(),
  organizationType: ContractorOrganizationTypeSchema,
  description: z.string(),
  city: z.string(),
  competencies: z.array(z.string()),
  services: z.array(z.string()),
  industries: z.array(z.string()),
  supportedApproaches: z.array(SolutionApproachSchema),
  systemsStack: z.array(z.string()),
  verifiedResultsSummary: z.array(z.string()),
  reputationScore: z.number().min(0).max(5),
  completedPilotsCount: z.number().int().nonnegative(),
  verificationStatus: ContractorVerificationStatusSchema,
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
