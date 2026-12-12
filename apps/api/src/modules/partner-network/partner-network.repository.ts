import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import type { PartnerCase, PartnerProfile } from '@app/shared';
import { eq } from 'drizzle-orm';
import { partnerCases, partnerProfiles } from './partner-network.schema';
import { PARTNER_PROFILE_SEEDS } from './partner-network.seed';

export interface PartnerNetworkRepository {
  listPartners(): Promise<PartnerProfile[]>;
  findPartnerById(partnerId: string): Promise<PartnerProfile | null>;
  savePartner(partner: PartnerProfile): Promise<PartnerProfile>;
  listCases(): Promise<PartnerCase[]>;
  findCaseById(caseId: string): Promise<PartnerCase | null>;
  findCaseBySessionId(sessionId: string): Promise<PartnerCase | null>;
  listCasesByPartnerId(partnerId: string): Promise<PartnerCase[]>;
  saveCase(partnerCase: PartnerCase): Promise<PartnerCase>;
}

function byUpdatedAtDesc(left: { updatedAt: string }, right: { updatedAt: string }): number {
  return right.updatedAt.localeCompare(left.updatedAt);
}

export class DrizzlePartnerNetworkRepository implements PartnerNetworkRepository {
  async listPartners(): Promise<PartnerProfile[]> {
    const rows = await getDb().select().from(partnerProfiles);
    return rows.map((row) => row.details).sort(byUpdatedAtDesc);
  }

  async findPartnerById(partnerId: string): Promise<PartnerProfile | null> {
    const [row] = await getDb()
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.id, partnerId))
      .limit(1);
    return row?.details ?? null;
  }

  async savePartner(partner: PartnerProfile): Promise<PartnerProfile> {
    const [row] = await getDb()
      .insert(partnerProfiles)
      .values({
        id: partner.id,
        displayName: partner.displayName,
        organizationName: partner.organizationName,
        acquisitionMechanism: partner.acquisitionMechanism,
        sourceCaseId: partner.sourceCaseId,
        verificationStatus: partner.verificationStatus,
        availability: partner.availability,
        entryFeeFree: partner.entryFeeFree,
        casesTransferredCount: partner.casesTransferredCount,
        completedCasesCount: partner.completedCasesCount,
        returnedToPlatformCount: partner.returnedToPlatformCount,
        details: partner,
        createdAt: new Date(partner.createdAt),
        updatedAt: new Date(partner.updatedAt),
      })
      .onConflictDoUpdate({
        target: partnerProfiles.id,
        set: {
          displayName: partner.displayName,
          organizationName: partner.organizationName,
          acquisitionMechanism: partner.acquisitionMechanism,
          sourceCaseId: partner.sourceCaseId,
          verificationStatus: partner.verificationStatus,
          availability: partner.availability,
          entryFeeFree: partner.entryFeeFree,
          casesTransferredCount: partner.casesTransferredCount,
          completedCasesCount: partner.completedCasesCount,
          returnedToPlatformCount: partner.returnedToPlatformCount,
          details: partner,
          updatedAt: new Date(partner.updatedAt),
        },
      })
      .returning();
    return row?.details ?? partner;
  }

  async listCases(): Promise<PartnerCase[]> {
    const rows = await getDb().select().from(partnerCases);
    return rows.map((row) => row.details).sort(byUpdatedAtDesc);
  }

  async findCaseById(caseId: string): Promise<PartnerCase | null> {
    const [row] = await getDb()
      .select()
      .from(partnerCases)
      .where(eq(partnerCases.id, caseId))
      .limit(1);
    return row?.details ?? null;
  }

  async findCaseBySessionId(sessionId: string): Promise<PartnerCase | null> {
    const rows = await getDb()
      .select()
      .from(partnerCases)
      .where(eq(partnerCases.diagnosticSessionId, sessionId));
    const sorted = rows.map((row) => row.details).sort(byUpdatedAtDesc);
    return sorted[0] ?? null;
  }

  async listCasesByPartnerId(partnerId: string): Promise<PartnerCase[]> {
    const rows = await getDb()
      .select()
      .from(partnerCases)
      .where(eq(partnerCases.partnerId, partnerId));
    return rows.map((row) => row.details).sort(byUpdatedAtDesc);
  }

  async saveCase(partnerCase: PartnerCase): Promise<PartnerCase> {
    const [row] = await getDb()
      .insert(partnerCases)
      .values({
        id: partnerCase.id,
        caseNumber: partnerCase.caseNumber,
        diagnosticSessionId: partnerCase.diagnosticSessionId,
        businessRequestId: partnerCase.businessRequestId,
        customerUserId: partnerCase.customerUserId,
        partnerId: partnerCase.partnerId,
        stage: partnerCase.stage,
        interactionModel: partnerCase.interactionModel,
        keepsCaseInEcosystem: partnerCase.keepsCaseInEcosystem,
        customerConsentStatus: partnerCase.customerConsentStatus,
        assignedCuratorUserId: partnerCase.assignedCuratorUserId,
        details: partnerCase,
        createdAt: new Date(partnerCase.createdAt),
        updatedAt: new Date(partnerCase.updatedAt),
      })
      .onConflictDoUpdate({
        target: partnerCases.id,
        set: {
          caseNumber: partnerCase.caseNumber,
          diagnosticSessionId: partnerCase.diagnosticSessionId,
          businessRequestId: partnerCase.businessRequestId,
          customerUserId: partnerCase.customerUserId,
          partnerId: partnerCase.partnerId,
          stage: partnerCase.stage,
          interactionModel: partnerCase.interactionModel,
          keepsCaseInEcosystem: partnerCase.keepsCaseInEcosystem,
          customerConsentStatus: partnerCase.customerConsentStatus,
          assignedCuratorUserId: partnerCase.assignedCuratorUserId,
          details: partnerCase,
          updatedAt: new Date(partnerCase.updatedAt),
        },
      })
      .returning();
    return row?.details ?? partnerCase;
  }
}

export class InMemoryPartnerNetworkRepository implements PartnerNetworkRepository {
  private partnersById = new Map<string, PartnerProfile>();
  private casesById = new Map<string, PartnerCase>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.partnersById = new Map(
      PARTNER_PROFILE_SEEDS.map((partner) => [partner.id, structuredClone(partner)]),
    );
    this.casesById = new Map();
  }

  async listPartners(): Promise<PartnerProfile[]> {
    return Array.from(this.partnersById.values())
      .map((partner) => structuredClone(partner))
      .sort(byUpdatedAtDesc);
  }

  async findPartnerById(partnerId: string): Promise<PartnerProfile | null> {
    const found = this.partnersById.get(partnerId);
    return found ? structuredClone(found) : null;
  }

  async savePartner(partner: PartnerProfile): Promise<PartnerProfile> {
    this.partnersById.set(partner.id, structuredClone(partner));
    return structuredClone(partner);
  }

  async listCases(): Promise<PartnerCase[]> {
    return Array.from(this.casesById.values())
      .map((partnerCase) => structuredClone(partnerCase))
      .sort(byUpdatedAtDesc);
  }

  async findCaseById(caseId: string): Promise<PartnerCase | null> {
    const found = this.casesById.get(caseId);
    return found ? structuredClone(found) : null;
  }

  async findCaseBySessionId(sessionId: string): Promise<PartnerCase | null> {
    const matches = Array.from(this.casesById.values())
      .filter((partnerCase) => partnerCase.diagnosticSessionId === sessionId)
      .sort(byUpdatedAtDesc);
    const first = matches[0];
    return first ? structuredClone(first) : null;
  }

  async listCasesByPartnerId(partnerId: string): Promise<PartnerCase[]> {
    return Array.from(this.casesById.values())
      .filter((partnerCase) => partnerCase.partnerId === partnerId)
      .map((partnerCase) => structuredClone(partnerCase))
      .sort(byUpdatedAtDesc);
  }

  async saveCase(partnerCase: PartnerCase): Promise<PartnerCase> {
    this.casesById.set(partnerCase.id, structuredClone(partnerCase));
    return structuredClone(partnerCase);
  }
}

const inMemoryPartnerNetworkRepository = new InMemoryPartnerNetworkRepository();
let drizzlePartnerNetworkRepository: DrizzlePartnerNetworkRepository | null = null;

export function getPartnerNetworkRepository(): PartnerNetworkRepository {
  if (!config.DATABASE_URL) {
    return inMemoryPartnerNetworkRepository;
  }
  if (!drizzlePartnerNetworkRepository) {
    drizzlePartnerNetworkRepository = new DrizzlePartnerNetworkRepository();
  }
  return drizzlePartnerNetworkRepository;
}

export function resetPartnerNetworkRepository(): void {
  inMemoryPartnerNetworkRepository.reset();
}
