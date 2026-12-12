import type {
  ContractorViolationRecord,
  ImplementationEffectState,
  SolutionApproach,
} from '@app/shared';

export interface RecordSafeDealAcceptedInput {
  contractorId: string;
  safeDealId: string;
  obligationUnitId?: string;
  counterpartyKey?: string | null;
  isRepeatCollaboration?: boolean;
  sourceProjectId?: string | null;
  eventKey?: string;
  projectTitle: string;
  clientName: string | null;
  clientIndustry: string;
  businessProblem: string;
  solutionType: string;
  approach: SolutionApproach;
  usedAi: boolean;
  solutionDescription: string;
  servicesProvided: string[];
  technologies: string[];
  actualCostRub: number;
  actualDurationDays: number;
  completedOnTime: boolean;
  delayFaultParty?: 'executor' | 'customer' | 'mutual' | 'external_or_force_majeure' | 'unknown';
  contractorFaultDelayCount?: number;
  hideClientName?: boolean;
  metricsEvaluationApplicable?: boolean;
  metricsEvaluationDue?: boolean;
}

export interface RecordSafeDealVerifiedMetricsInput {
  contractorId: string;
  safeDealId: string;
  obligationUnitId?: string;
  eventKey?: string;
  metricsStatus: 'checked_by_curator' | 'not_evaluated' | 'disputed';
  verifiedMetricsSummary: Array<{
    metricName: string;
    unit: string;
    beforeValueLabel: string;
    afterValueLabel: string;
    effectSummary: string;
    agreedTargetLabel?: string | null;
    targetAchieved?: boolean | null;
    effectState?: ImplementationEffectState;
    isPubliclyDisclosed?: boolean;
    contextNote?: string | null;
  }>;
  achievedKpi: boolean;
  evaluationPeriodLabel: string | null;
}

export interface RecordSafeDealPenaltyInput {
  contractorId: string;
  safeDealId?: string;
  obligationUnitId?: string;
  eventKey?: string;
  contractorFaultDelaysDelta?: number;
  justifiedClaimsDelta?: number;
  hasOpenDispute?: boolean;
  delayFaultParty?: 'executor' | 'customer' | 'mutual' | 'external_or_force_majeure' | 'unknown';
  violationDecision?: ContractorViolationRecord;
  revokeViolationId?: string;
}

export {
  recordSafeDealAcceptedOnContractor,
  recordSafeDealPenaltyOnContractor,
  recordSafeDealVerifiedMetricsOnContractor,
} from './contractor.deals';
export { resetContractorRepository } from './contractor.repository';
export { contractorRoutes } from './contractor.routes';
export { seedContractors } from './contractor.seed';
export {
  type EnsureContractorProfileForRoleActivationInput,
  ensureContractorProfileForRoleActivation,
  findContractorFullProfileById,
  findContractorFullProfileByOwnerUserId,
  findPublicContractorById,
  getUserAccountRestrictionStatus,
  listAllContractorFullProfiles,
  listPublicVerifiedContractors,
} from './contractor.service';
