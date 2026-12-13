import type { CollaborationProposalTzSnapshot, MarketplaceOrder } from '@app/shared';

export type Order = {
  id: string;
  version?: string;
  createdAt?: string;
  scale?: string;
  customerName?: string;
  title: string;
  industry: string;
  service?: string;
  solution?: string;
  technology?: string;
  problem: string;
  summary: string;
  spec: string;
  notes?: string;
  letter?: string;
  budget?: number;
  weeks?: number;
  recipient?: string;
};

const timelineWeeks: Record<string, number> = {
  asap_pilot_2_4_weeks: 3,
  '1_2_months': 6,
  '3_4_months': 14,
  '6_plus_months': 24,
};

export function orderSpec(snapshot: CollaborationProposalTzSnapshot) {
  return [
    snapshot.executiveSummary,
    ...snapshot.sections.map(({ title, content }) => title + '\n' + content),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Maps a real marketplace listing from `apps/api` onto the PoDelu `Order`
 * shape so the contractor screens render it without changing their markup.
 */
export function orderFromMarketplace(item: MarketplaceOrder): Order {
  const weeks = item.durationDays
    ? Math.max(1, Math.ceil(item.durationDays / 7))
    : timelineWeeks[item.desiredTimeline];
  const budget = item.definedBudgetRub ?? item.budgetMaxRub ?? undefined;
  return {
    id: item.id,
    version: String(item.approvedTzSnapshot.version),
    createdAt: item.publishedAt,
    scale: item.desiredTimelineLabel,
    customerName: item.publicCompanyLabel,
    title: item.title,
    industry: item.industry,
    service: item.requiredServices[0] ?? '',
    solution: item.solutionType,
    technology: item.technologies.slice(0, 3).join(', '),
    problem: item.businessProblem,
    summary: item.proposedSolutionSummary,
    spec: orderSpec(item.approvedTzSnapshot),
    notes: item.customerNote ?? undefined,
    budget: budget === null ? undefined : budget,
    weeks,
    recipient: undefined,
  };
}
