import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import type {
  CollaborationFormatNegotiation,
  CollaborationStatusHistoryEntry,
  CommercialProposalVersion,
} from '@app/shared';
import { eq } from 'drizzle-orm';
import {
  collaborationNegotiations,
  collaborationStatusHistory,
  commercialProposals,
} from './collaboration.schema';

export interface CollaborationRepository {
  listProposalsBySessionId(sessionId: string): Promise<CommercialProposalVersion[]>;
  listProposalsByThreadId(threadId: string): Promise<CommercialProposalVersion[]>;
  findProposalById(proposalId: string): Promise<CommercialProposalVersion | null>;
  saveProposal(proposal: CommercialProposalVersion): Promise<CommercialProposalVersion>;
  listNegotiationsBySessionId(sessionId: string): Promise<CollaborationFormatNegotiation[]>;
  findNegotiationByThreadId(threadId: string): Promise<CollaborationFormatNegotiation | null>;
  saveNegotiation(
    negotiation: CollaborationFormatNegotiation,
    customerUserId: string,
  ): Promise<CollaborationFormatNegotiation>;
  listStatusHistoryBySessionId(sessionId: string): Promise<CollaborationStatusHistoryEntry[]>;
  listStatusHistoryByThreadId(threadId: string): Promise<CollaborationStatusHistoryEntry[]>;
  appendStatusHistoryEntry(
    entry: CollaborationStatusHistoryEntry,
  ): Promise<CollaborationStatusHistoryEntry>;
}

function byVersion(left: CommercialProposalVersion, right: CommercialProposalVersion): number {
  return left.version - right.version || left.createdAt.localeCompare(right.createdAt);
}

function byCreatedAtDesc(
  left: CollaborationStatusHistoryEntry,
  right: CollaborationStatusHistoryEntry,
): number {
  return right.createdAt.localeCompare(left.createdAt);
}

export class DrizzleCollaborationRepository implements CollaborationRepository {
  async listProposalsBySessionId(sessionId: string): Promise<CommercialProposalVersion[]> {
    const rows = await getDb()
      .select()
      .from(commercialProposals)
      .where(eq(commercialProposals.sessionId, sessionId));
    return rows.map((row) => row.details).sort(byVersion);
  }

  async listProposalsByThreadId(threadId: string): Promise<CommercialProposalVersion[]> {
    const rows = await getDb()
      .select()
      .from(commercialProposals)
      .where(eq(commercialProposals.threadId, threadId));
    return rows.map((row) => row.details).sort(byVersion);
  }

  async findProposalById(proposalId: string): Promise<CommercialProposalVersion | null> {
    const [row] = await getDb()
      .select()
      .from(commercialProposals)
      .where(eq(commercialProposals.id, proposalId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveProposal(proposal: CommercialProposalVersion): Promise<CommercialProposalVersion> {
    const [row] = await getDb()
      .insert(commercialProposals)
      .values({
        id: proposal.id,
        proposalGroupId: proposal.proposalGroupId,
        sessionId: proposal.sessionId,
        threadId: proposal.threadId,
        contractorId: proposal.contractorId,
        customerUserId: proposal.customerUserId,
        version: proposal.version,
        details: proposal,
        createdAt: new Date(proposal.createdAt),
        updatedAt: new Date(proposal.updatedAt),
      })
      .onConflictDoUpdate({
        target: commercialProposals.id,
        set: { details: proposal, updatedAt: new Date(proposal.updatedAt) },
      })
      .returning();
    return row?.details ?? proposal;
  }

  async listNegotiationsBySessionId(sessionId: string): Promise<CollaborationFormatNegotiation[]> {
    const rows = await getDb()
      .select()
      .from(collaborationNegotiations)
      .where(eq(collaborationNegotiations.sessionId, sessionId));
    return rows.map((row) => row.details);
  }

  async findNegotiationByThreadId(
    threadId: string,
  ): Promise<CollaborationFormatNegotiation | null> {
    const [row] = await getDb()
      .select()
      .from(collaborationNegotiations)
      .where(eq(collaborationNegotiations.threadId, threadId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveNegotiation(
    negotiation: CollaborationFormatNegotiation,
    customerUserId: string,
  ): Promise<CollaborationFormatNegotiation> {
    const [row] = await getDb()
      .insert(collaborationNegotiations)
      .values({
        threadId: negotiation.threadId,
        sessionId: negotiation.sessionId,
        contractorId: negotiation.contractorId,
        customerUserId,
        details: negotiation,
        updatedAt: new Date(negotiation.updatedAt),
      })
      .onConflictDoUpdate({
        target: collaborationNegotiations.threadId,
        set: {
          details: negotiation,
          updatedAt: new Date(negotiation.updatedAt),
        },
      })
      .returning();
    return row?.details ?? negotiation;
  }

  async listStatusHistoryBySessionId(
    sessionId: string,
  ): Promise<CollaborationStatusHistoryEntry[]> {
    const rows = await getDb()
      .select()
      .from(collaborationStatusHistory)
      .where(eq(collaborationStatusHistory.sessionId, sessionId));
    return rows.map((row) => row.details).sort(byCreatedAtDesc);
  }

  async listStatusHistoryByThreadId(threadId: string): Promise<CollaborationStatusHistoryEntry[]> {
    const rows = await getDb()
      .select()
      .from(collaborationStatusHistory)
      .where(eq(collaborationStatusHistory.threadId, threadId));
    return rows.map((row) => row.details).sort(byCreatedAtDesc);
  }

  async appendStatusHistoryEntry(
    entry: CollaborationStatusHistoryEntry,
  ): Promise<CollaborationStatusHistoryEntry> {
    const [row] = await getDb()
      .insert(collaborationStatusHistory)
      .values({
        id: entry.id,
        sessionId: entry.sessionId,
        threadId: entry.threadId,
        details: entry,
        createdAt: new Date(entry.createdAt),
      })
      .onConflictDoNothing({ target: collaborationStatusHistory.id })
      .returning();
    return row?.details ?? entry;
  }
}

export class InMemoryCollaborationRepository implements CollaborationRepository {
  private proposalsById = new Map<string, CommercialProposalVersion>();
  private negotiationsByThreadId = new Map<string, CollaborationFormatNegotiation>();
  private statusHistoryById = new Map<string, CollaborationStatusHistoryEntry>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.proposalsById = new Map();
    this.negotiationsByThreadId = new Map();
    this.statusHistoryById = new Map();
  }

  async listProposalsBySessionId(sessionId: string): Promise<CommercialProposalVersion[]> {
    return Array.from(this.proposalsById.values())
      .filter((proposal) => proposal.sessionId === sessionId)
      .map((proposal) => structuredClone(proposal))
      .sort(byVersion);
  }

  async listProposalsByThreadId(threadId: string): Promise<CommercialProposalVersion[]> {
    return Array.from(this.proposalsById.values())
      .filter((proposal) => proposal.threadId === threadId)
      .map((proposal) => structuredClone(proposal))
      .sort(byVersion);
  }

  async findProposalById(proposalId: string): Promise<CommercialProposalVersion | null> {
    const proposal = this.proposalsById.get(proposalId);
    return proposal ? structuredClone(proposal) : null;
  }

  async saveProposal(proposal: CommercialProposalVersion): Promise<CommercialProposalVersion> {
    this.proposalsById.set(proposal.id, structuredClone(proposal));
    return structuredClone(proposal);
  }

  async listNegotiationsBySessionId(sessionId: string): Promise<CollaborationFormatNegotiation[]> {
    return Array.from(this.negotiationsByThreadId.values())
      .filter((negotiation) => negotiation.sessionId === sessionId)
      .map((negotiation) => structuredClone(negotiation));
  }

  async findNegotiationByThreadId(
    threadId: string,
  ): Promise<CollaborationFormatNegotiation | null> {
    const negotiation = this.negotiationsByThreadId.get(threadId);
    return negotiation ? structuredClone(negotiation) : null;
  }

  async saveNegotiation(
    negotiation: CollaborationFormatNegotiation,
    _customerUserId: string,
  ): Promise<CollaborationFormatNegotiation> {
    this.negotiationsByThreadId.set(negotiation.threadId, structuredClone(negotiation));
    return structuredClone(negotiation);
  }

  async listStatusHistoryBySessionId(
    sessionId: string,
  ): Promise<CollaborationStatusHistoryEntry[]> {
    return Array.from(this.statusHistoryById.values())
      .filter((entry) => entry.sessionId === sessionId)
      .map((entry) => structuredClone(entry))
      .sort(byCreatedAtDesc);
  }

  async listStatusHistoryByThreadId(threadId: string): Promise<CollaborationStatusHistoryEntry[]> {
    return Array.from(this.statusHistoryById.values())
      .filter((entry) => entry.threadId === threadId)
      .map((entry) => structuredClone(entry))
      .sort(byCreatedAtDesc);
  }

  async appendStatusHistoryEntry(
    entry: CollaborationStatusHistoryEntry,
  ): Promise<CollaborationStatusHistoryEntry> {
    if (!this.statusHistoryById.has(entry.id)) {
      this.statusHistoryById.set(entry.id, structuredClone(entry));
    }
    return structuredClone(entry);
  }
}

const inMemoryCollaborationRepository = new InMemoryCollaborationRepository();
let drizzleCollaborationRepository: DrizzleCollaborationRepository | null = null;

export function getCollaborationRepository(): CollaborationRepository {
  if (!config.DATABASE_URL) {
    return inMemoryCollaborationRepository;
  }
  if (!drizzleCollaborationRepository) {
    drizzleCollaborationRepository = new DrizzleCollaborationRepository();
  }
  return drizzleCollaborationRepository;
}

export function resetCollaborationRepository(): void {
  inMemoryCollaborationRepository.reset();
}
