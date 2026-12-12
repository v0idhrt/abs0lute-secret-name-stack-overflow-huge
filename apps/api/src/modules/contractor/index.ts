import type { SolutionApproach } from '@app/shared';

export interface RecordSafeDealAcceptedInput {
  contractorId: string;
  safeDealId: string;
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
  contractorFaultDelayCount?: number;
  hideClientName?: boolean;
}

export interface RecordSafeDealVerifiedMetricsInput {
  contractorId: string;
  safeDealId: string;
  metricsStatus: 'checked_by_curator' | 'not_evaluated' | 'disputed';
  verifiedMetricsSummary: Array<{
    metricName: string;
    unit: string;
    beforeValueLabel: string;
    afterValueLabel: string;
    effectSummary: string;
  }>;
  achievedKpi: boolean;
  evaluationPeriodLabel: string | null;
}

export interface RecordSafeDealPenaltyInput {
  contractorId: string;
  contractorFaultDelaysDelta?: number;
  justifiedClaimsDelta?: number;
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
  findContractorFullProfileById,
  findContractorFullProfileByOwnerUserId,
  findPublicContractorById,
  listPublicVerifiedContractors,
} from './contractor.service';
