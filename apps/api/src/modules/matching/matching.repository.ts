import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import type {
  CollaborationProposal,
  CollaborationProposalStatus,
  CollaborationProposalTzSnapshot,
  ContractorSummary,
  ContractorVerificationStatus,
  DesiredTimeline,
} from '@app/shared';
import { and, desc, eq } from 'drizzle-orm';
import {
  type CollaborationProposalRow,
  collaborationProposals,
  matchingContractors,
} from './matching.schema';
import { DEFAULT_CONTRACTORS } from './matching.seed';

export interface CreateCollaborationProposalInput {
  sessionId: string;
  businessProfileId: string;
  businessRequestId: string;
  createdByUserId: string;
  contractorId: string;
  contractorName: string;
  contractorHeadline: string;
  contractorVerificationStatus: ContractorVerificationStatus;
  status: CollaborationProposalStatus;
  approvedTzSnapshot: CollaborationProposalTzSnapshot;
  customerNote: string | null;
  desiredTimeline: DesiredTimeline;
  desiredTimelineLabel: string;
  budgetLabel: string;
  definedBudgetRub: number | null;
  coverLetter: string | null;
}

export interface UpdateCollaborationProposalPatch {
  status?: CollaborationProposalStatus;
  approvedTzSnapshot?: CollaborationProposalTzSnapshot;
  customerNote?: string | null;
  desiredTimeline?: DesiredTimeline;
  desiredTimelineLabel?: string;
  budgetLabel?: string;
  definedBudgetRub?: number | null;
  coverLetter?: string | null;
}

export interface MatchingRepository {
  listContractors(): Promise<ContractorSummary[]>;
  findContractorById(contractorId: string): Promise<ContractorSummary | null>;
  listProposalsBySessionId(
    businessProfileId: string,
    sessionId: string,
  ): Promise<CollaborationProposal[]>;
  findProposalBySessionAndContractor(
    businessProfileId: string,
    sessionId: string,
    contractorId: string,
  ): Promise<CollaborationProposal | null>;
  createProposal(input: CreateCollaborationProposalInput): Promise<CollaborationProposal>;
  updateProposal(
    proposalId: string,
    patch: UpdateCollaborationProposalPatch,
  ): Promise<CollaborationProposal>;
}

type StoredCollaborationProposal = CollaborationProposal & { createdByUserId: string };

function toPublicProposal(proposal: StoredCollaborationProposal): CollaborationProposal {
  return {
    id: proposal.id,
    sessionId: proposal.sessionId,
    businessProfileId: proposal.businessProfileId,
    businessRequestId: proposal.businessRequestId,
    contractorId: proposal.contractorId,
    contractorName: proposal.contractorName,
    contractorHeadline: proposal.contractorHeadline,
    contractorVerificationStatus: proposal.contractorVerificationStatus,
    status: proposal.status,
    approvedTzSnapshot: proposal.approvedTzSnapshot,
    customerNote: proposal.customerNote,
    desiredTimeline: proposal.desiredTimeline,
    desiredTimelineLabel: proposal.desiredTimelineLabel,
    budgetLabel: proposal.budgetLabel,
    definedBudgetRub: proposal.definedBudgetRub,
    coverLetter: proposal.coverLetter,
    sentAt: proposal.sentAt,
    updatedAt: proposal.updatedAt,
  };
}

function mapProposalRow(row: CollaborationProposalRow): CollaborationProposal {
  return {
    id: row.id,
    sessionId: row.sessionId,
    businessProfileId: row.businessProfileId,
    businessRequestId: row.businessRequestId,
    contractorId: row.contractorId,
    contractorName: row.contractorName,
    contractorHeadline: row.contractorHeadline,
    contractorVerificationStatus: row.contractorVerificationStatus,
    status: row.status,
    approvedTzSnapshot: row.approvedTzSnapshot,
    customerNote: row.customerNote ?? null,
    desiredTimeline: row.desiredTimeline,
    desiredTimelineLabel: row.desiredTimelineLabel,
    budgetLabel: row.budgetLabel,
    definedBudgetRub: row.definedBudgetRub ?? null,
    coverLetter: row.coverLetter ?? null,
    sentAt: row.sentAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class DrizzleMatchingRepository implements MatchingRepository {
  private async loadContractorCatalogue(): Promise<ContractorSummary[]> {
    const rows = await getDb().select().from(matchingContractors);
    if (rows.length === 0) {
      return [...DEFAULT_CONTRACTORS];
    }
    return rows.map((row) => row.details);
  }

  async listContractors(): Promise<ContractorSummary[]> {
    return this.loadContractorCatalogue();
  }

  async findContractorById(contractorId: string): Promise<ContractorSummary | null> {
    const contractors = await this.loadContractorCatalogue();
    return contractors.find((contractor) => contractor.id === contractorId) ?? null;
  }

  async listProposalsBySessionId(
    businessProfileId: string,
    sessionId: string,
  ): Promise<CollaborationProposal[]> {
    const rows = await getDb()
      .select()
      .from(collaborationProposals)
      .where(
        and(
          eq(collaborationProposals.businessProfileId, businessProfileId),
          eq(collaborationProposals.sessionId, sessionId),
        ),
      )
      .orderBy(desc(collaborationProposals.sentAt));
    return rows.map(mapProposalRow);
  }

  async findProposalBySessionAndContractor(
    businessProfileId: string,
    sessionId: string,
    contractorId: string,
  ): Promise<CollaborationProposal | null> {
    const [row] = await getDb()
      .select()
      .from(collaborationProposals)
      .where(
        and(
          eq(collaborationProposals.businessProfileId, businessProfileId),
          eq(collaborationProposals.sessionId, sessionId),
          eq(collaborationProposals.contractorId, contractorId),
        ),
      )
      .limit(1);
    return row ? mapProposalRow(row) : null;
  }

  async createProposal(input: CreateCollaborationProposalInput): Promise<CollaborationProposal> {
    const now = new Date();
    const [row] = await getDb()
      .insert(collaborationProposals)
      .values({ ...input, sentAt: now, updatedAt: now })
      .returning();
    if (!row) {
      throw new Error('Failed to create collaboration proposal');
    }
    return mapProposalRow(row);
  }

  async updateProposal(
    proposalId: string,
    patch: UpdateCollaborationProposalPatch,
  ): Promise<CollaborationProposal> {
    const [row] = await getDb()
      .update(collaborationProposals)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(collaborationProposals.id, proposalId))
      .returning();
    if (!row) {
      throw new Error('Collaboration proposal not found');
    }
    return mapProposalRow(row);
  }
}

export class InMemoryMatchingRepository implements MatchingRepository {
  private contractorsById = new Map<string, ContractorSummary>(
    DEFAULT_CONTRACTORS.map((contractor) => [contractor.id, contractor]),
  );

  private proposalsById = new Map<string, StoredCollaborationProposal>();

  reset(): void {
    this.contractorsById = new Map(
      DEFAULT_CONTRACTORS.map((contractor) => [contractor.id, contractor]),
    );
    this.proposalsById.clear();
  }

  async listContractors(): Promise<ContractorSummary[]> {
    return Array.from(this.contractorsById.values()).map((contractor) =>
      structuredClone(contractor),
    );
  }

  async findContractorById(contractorId: string): Promise<ContractorSummary | null> {
    const contractor = this.contractorsById.get(contractorId);
    return contractor ? structuredClone(contractor) : null;
  }

  async listProposalsBySessionId(
    businessProfileId: string,
    sessionId: string,
  ): Promise<CollaborationProposal[]> {
    return Array.from(this.proposalsById.values())
      .filter(
        (proposal) =>
          proposal.businessProfileId === businessProfileId && proposal.sessionId === sessionId,
      )
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
      .map(toPublicProposal);
  }

  async findProposalBySessionAndContractor(
    businessProfileId: string,
    sessionId: string,
    contractorId: string,
  ): Promise<CollaborationProposal | null> {
    const found = Array.from(this.proposalsById.values()).find(
      (proposal) =>
        proposal.businessProfileId === businessProfileId &&
        proposal.sessionId === sessionId &&
        proposal.contractorId === contractorId,
    );
    return found ? toPublicProposal(found) : null;
  }

  async createProposal(input: CreateCollaborationProposalInput): Promise<CollaborationProposal> {
    const nowIso = new Date().toISOString();
    const proposal: StoredCollaborationProposal = {
      id: randomUUID(),
      sessionId: input.sessionId,
      businessProfileId: input.businessProfileId,
      businessRequestId: input.businessRequestId,
      createdByUserId: input.createdByUserId,
      contractorId: input.contractorId,
      contractorName: input.contractorName,
      contractorHeadline: input.contractorHeadline,
      contractorVerificationStatus: input.contractorVerificationStatus,
      status: input.status,
      approvedTzSnapshot: structuredClone(input.approvedTzSnapshot),
      customerNote: input.customerNote,
      desiredTimeline: input.desiredTimeline,
      desiredTimelineLabel: input.desiredTimelineLabel,
      budgetLabel: input.budgetLabel,
      definedBudgetRub: input.definedBudgetRub,
      coverLetter: input.coverLetter,
      sentAt: nowIso,
      updatedAt: nowIso,
    };
    this.proposalsById.set(proposal.id, structuredClone(proposal));
    return toPublicProposal(proposal);
  }

  async updateProposal(
    proposalId: string,
    patch: UpdateCollaborationProposalPatch,
  ): Promise<CollaborationProposal> {
    const existing = this.proposalsById.get(proposalId);
    if (!existing) {
      throw new Error('Collaboration proposal not found');
    }
    const updated: StoredCollaborationProposal = {
      ...existing,
      ...patch,
      approvedTzSnapshot: patch.approvedTzSnapshot
        ? structuredClone(patch.approvedTzSnapshot)
        : existing.approvedTzSnapshot,
      updatedAt: new Date().toISOString(),
    };
    this.proposalsById.set(proposalId, structuredClone(updated));
    return toPublicProposal(updated);
  }
}

const inMemoryMatchingRepository = new InMemoryMatchingRepository();
let drizzleMatchingRepository: DrizzleMatchingRepository | null = null;

export function getMatchingRepository(): MatchingRepository {
  if (!config.DATABASE_URL) {
    return inMemoryMatchingRepository;
  }

  if (!drizzleMatchingRepository) {
    drizzleMatchingRepository = new DrizzleMatchingRepository();
  }

  return drizzleMatchingRepository;
}

export function resetMatchingRepository(): void {
  inMemoryMatchingRepository.reset();
}
