import type { ProjectDeal } from '@app/shared';
import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Extra internal context that is never exposed through the public deal DTO.
 * It lets acceptance create a factual safe-deal portfolio case and compute ROI
 * without leaking customer-only diagnostic details to the contractor.
 */
export interface DealHiddenContext {
  clientIndustry: string;
  businessProblem: string;
  solutionType: string;
  usedAi: boolean;
  servicesProvided: string[];
  technologies: string[];
  additionalImplementationCostRub: number;
  hideClientName: boolean;
}

export type StoredProjectDeal = ProjectDeal & { hidden: DealHiddenContext };

export const projectDeals = pgTable(
  'project_deals',
  {
    id: text('id').primaryKey(),
    sessionId: uuid('session_id').notNull(),
    businessProfileId: uuid('business_profile_id').notNull(),
    customerUserId: uuid('customer_user_id').notNull(),
    contractorId: text('contractor_id').notNull(),
    contractorOwnerUserId: uuid('contractor_owner_user_id'),
    details: jsonb('details').$type<StoredProjectDeal>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('project_deals_session_idx').on(table.sessionId),
    index('project_deals_customer_idx').on(table.customerUserId),
    index('project_deals_contractor_idx').on(table.contractorId),
  ],
);

export type ProjectDealRow = typeof projectDeals.$inferSelect;
