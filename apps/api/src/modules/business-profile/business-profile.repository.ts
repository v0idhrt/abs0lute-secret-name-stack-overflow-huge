import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import { resetInMemoryObjectStorageForTests } from '@api/core/storage';
import {
  type BusinessDocument,
  type BusinessDocumentKind,
  type BusinessMember,
  type BusinessProfile,
  type BusinessRequest,
  type BusinessSystem,
  type BusinessWorkspaceResponse,
  type CustomerTrack,
  type DeepSearchSummary,
  type DocumentExtractionStatus,
  type EmployeeRange,
  type InteractionHistoryItem,
  type LegalEntityType,
  normalizeCustomerTrack,
  type RequestStatus,
  type RequestType,
  type SystemCategory,
  type SystemUsageStatus,
  type TrackedStringField,
  type TrackedStringListField,
} from '@app/shared';
import { and, desc, eq } from 'drizzle-orm';
import {
  type BusinessDocumentRow,
  type BusinessInteractionRow,
  type BusinessMemberRow,
  type BusinessProfileRow,
  type BusinessRequestRow,
  type BusinessSystemRow,
  businessDocuments,
  businessInteractions,
  businessMembers,
  businessProfiles,
  businessRequests,
  businessSystems,
} from './business-profile.schema';
import { buildDemoBusinessProfileSeed } from './business-profile.seed';

const MAX_RECENT_INTERACTIONS = 50;
const DOCUMENT_PREVIEW_CHARS = 400;

export interface StoredBusinessDocument extends BusinessDocument {
  extractedText: string | null;
}

export interface CreateBusinessDocumentRecordInput {
  id?: string;
  businessProfileId: string;
  businessRequestId?: string | null;
  uploadedByUserId: string;
  kind: BusinessDocumentKind;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  storageBucket: string;
  storageKey: string;
  extractedText: string | null;
  extractedCharCount: number;
  extractionStatus: DocumentExtractionStatus;
}

export interface UpsertProfileInput {
  ownerUserId: string;
  organizationId?: string | null;
  customerTrack: CustomerTrack;
  companyName: string;
  inn: string | null;
  legalEntityType: LegalEntityType | null;
  website: string | null;
  industry: TrackedStringField;
  businessDescription: TrackedStringField;
  businessModel: TrackedStringField;
  activities: TrackedStringListField;
  productsAndServices: TrackedStringListField;
  clientCategories: TrackedStringListField;
  geography: TrackedStringField;
  employeeRange?: EmployeeRange | null;
  locationsCount?: number | null;
  lastDeepSearch: DeepSearchSummary | null;
  ownerPosition?: string | null;
}

export interface UpdateProfilePatch {
  organizationId?: string | null;
  customerTrack?: CustomerTrack;
  companyName?: string;
  inn?: string | null;
  legalEntityType?: LegalEntityType | null;
  website?: string | null;
  industry?: TrackedStringField;
  businessDescription?: TrackedStringField;
  businessModel?: TrackedStringField;
  activities?: TrackedStringListField;
  productsAndServices?: TrackedStringListField;
  clientCategories?: TrackedStringListField;
  geography?: TrackedStringField;
  employeeRange?: EmployeeRange | null;
  locationsCount?: number | null;
  lastDeepSearch?: DeepSearchSummary | null;
}

export interface ReplaceSystemInput {
  name: string;
  category: SystemCategory;
  usageStatus: SystemUsageStatus;
  purpose: string | null;
}

export interface CreateBusinessRequestRecordInput {
  businessProfileId: string;
  createdByUserId: string;
  sourceProjectId?: string | null;
  preselectedContractorId?: string | null;
  rawQuery: string;
  requestType: RequestType;
  desiredOutcome: string | null;
  status?: RequestStatus;
}

export interface UpdateBusinessRequestPatch {
  status?: RequestStatus;
  sourceProjectId?: string | null;
  preselectedContractorId?: string | null;
  identifiedProblem?: string | null;
  rootCauses?: string | null;
  desiredOutcome?: string | null;
  diagnosticSummary?: string | null;
  recommendedSolution?: string | null;
  selectedSolution?: string | null;
}

export interface CreateInteractionRecordInput {
  businessProfileId: string;
  userId: string;
  businessRequestId?: string | null;
  actionType: InteractionHistoryItem['actionType'];
  summary: string;
  payload: Record<string, unknown>;
}

export interface BusinessProfileRepository {
  findProfileByOwnerUserId(ownerUserId: string): Promise<BusinessProfile | null>;
  getWorkspaceByUserId(userId: string): Promise<BusinessWorkspaceResponse>;
  upsertProfileWithOwner(input: UpsertProfileInput): Promise<BusinessProfile>;
  updateProfile(profileId: string, patch: UpdateProfilePatch): Promise<BusinessProfile>;
  updateMemberPosition(
    profileId: string,
    userId: string,
    position: string | null,
  ): Promise<BusinessMember | null>;
  replaceSystems(profileId: string, systems: ReplaceSystemInput[]): Promise<BusinessSystem[]>;
  listRequestsByProfileId(profileId: string): Promise<BusinessRequest[]>;
  findRequestById(requestId: string): Promise<BusinessRequest | null>;
  createRequest(input: CreateBusinessRequestRecordInput): Promise<BusinessRequest>;
  updateRequest(
    requestId: string,
    patch: UpdateBusinessRequestPatch,
  ): Promise<BusinessRequest | null>;
  createDocument(input: CreateBusinessDocumentRecordInput): Promise<BusinessDocument>;
  listDocumentsByProfileId(
    profileId: string,
    businessRequestId?: string,
  ): Promise<StoredBusinessDocument[]>;
  findDocumentById(documentId: string): Promise<StoredBusinessDocument | null>;
  deleteDocument(documentId: string): Promise<boolean>;
  appendInteractions(items: CreateInteractionRecordInput[]): Promise<InteractionHistoryItem[]>;
}

function toPublicDocument(doc: StoredBusinessDocument): BusinessDocument {
  const { extractedText: _fullText, ...publicDoc } = doc;
  return publicDoc;
}

function mapProfileRow(row: BusinessProfileRow): BusinessProfile {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    organizationId: row.organizationId ?? null,
    customerTrack: normalizeCustomerTrack(row.customerTrack),
    companyName: row.companyName,
    inn: row.inn ?? null,
    legalEntityType: row.legalEntityType ?? null,
    website: row.website ?? null,
    industry: row.industry,
    businessDescription: row.businessDescription,
    businessModel: row.businessModel,
    activities: row.activities,
    productsAndServices: row.productsAndServices,
    clientCategories: row.clientCategories,
    geography: row.geography,
    employeeRange: row.employeeRange ?? null,
    locationsCount: row.locationsCount ?? null,
    lastDeepSearch: row.lastDeepSearch ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapMemberRow(row: BusinessMemberRow): BusinessMember {
  return {
    id: row.id,
    businessProfileId: row.businessProfileId,
    userId: row.userId,
    memberRole: row.memberRole,
    position: row.position ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapSystemRow(row: BusinessSystemRow): BusinessSystem {
  return {
    id: row.id,
    businessProfileId: row.businessProfileId,
    name: row.name,
    category: row.category,
    usageStatus: row.usageStatus,
    purpose: row.purpose ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRequestRow(row: BusinessRequestRow): BusinessRequest {
  return {
    id: row.id,
    businessProfileId: row.businessProfileId,
    createdByUserId: row.createdByUserId,
    sourceProjectId: row.sourceProjectId ?? null,
    preselectedContractorId: row.preselectedContractorId ?? null,
    rawQuery: row.rawQuery,
    requestType: row.requestType,
    identifiedProblem: row.identifiedProblem ?? null,
    rootCauses: row.rootCauses ?? null,
    desiredOutcome: row.desiredOutcome ?? null,
    diagnosticSummary: row.diagnosticSummary ?? null,
    recommendedSolution: row.recommendedSolution ?? null,
    selectedSolution: row.selectedSolution ?? null,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapInteractionRow(row: BusinessInteractionRow): InteractionHistoryItem {
  return {
    id: row.id,
    businessProfileId: row.businessProfileId,
    userId: row.userId,
    businessRequestId: row.businessRequestId ?? null,
    actionType: row.actionType,
    summary: row.summary,
    payload: row.payload,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapDocumentRow(row: BusinessDocumentRow): StoredBusinessDocument {
  return {
    id: row.id,
    businessProfileId: row.businessProfileId,
    businessRequestId: row.businessRequestId ?? null,
    uploadedByUserId: row.uploadedByUserId,
    kind: row.kind,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    storageBucket: row.storageBucket,
    storageKey: row.storageKey,
    extractedText: row.extractedText ?? null,
    extractedTextPreview: row.extractedText
      ? row.extractedText.slice(0, DOCUMENT_PREVIEW_CHARS)
      : null,
    extractedCharCount: row.extractedCharCount,
    extractionStatus: row.extractionStatus,
    createdAt: row.createdAt.toISOString(),
  };
}

export class DrizzleBusinessProfileRepository implements BusinessProfileRepository {
  async findProfileByOwnerUserId(ownerUserId: string): Promise<BusinessProfile | null> {
    const [row] = await getDb()
      .select()
      .from(businessProfiles)
      .where(eq(businessProfiles.ownerUserId, ownerUserId))
      .limit(1);

    return row ? mapProfileRow(row) : null;
  }

  async getWorkspaceByUserId(userId: string): Promise<BusinessWorkspaceResponse> {
    const db = getDb();
    const [profileRow] = await db
      .select()
      .from(businessProfiles)
      .where(eq(businessProfiles.ownerUserId, userId))
      .limit(1);

    if (!profileRow) {
      return {
        profile: null,
        member: null,
        systems: [],
        documents: [],
        requests: [],
        recentInteractions: [],
      };
    }

    const [memberRows, systemRows, documentRows, requestRows, interactionRows] = await Promise.all([
      db
        .select()
        .from(businessMembers)
        .where(
          and(
            eq(businessMembers.businessProfileId, profileRow.id),
            eq(businessMembers.userId, userId),
          ),
        )
        .limit(1),
      db.select().from(businessSystems).where(eq(businessSystems.businessProfileId, profileRow.id)),
      db
        .select()
        .from(businessDocuments)
        .where(eq(businessDocuments.businessProfileId, profileRow.id))
        .orderBy(desc(businessDocuments.createdAt)),
      db
        .select()
        .from(businessRequests)
        .where(eq(businessRequests.businessProfileId, profileRow.id))
        .orderBy(desc(businessRequests.createdAt)),
      db
        .select()
        .from(businessInteractions)
        .where(eq(businessInteractions.businessProfileId, profileRow.id))
        .orderBy(desc(businessInteractions.createdAt))
        .limit(MAX_RECENT_INTERACTIONS),
    ]);

    return {
      profile: mapProfileRow(profileRow),
      member: memberRows[0] ? mapMemberRow(memberRows[0]) : null,
      systems: systemRows.map(mapSystemRow),
      documents: documentRows.map((row) => toPublicDocument(mapDocumentRow(row))),
      requests: requestRows.map(mapRequestRow),
      recentInteractions: interactionRows.map(mapInteractionRow),
    };
  }

  async upsertProfileWithOwner(input: UpsertProfileInput): Promise<BusinessProfile> {
    const db = getDb();
    const now = new Date();
    const existing = await this.findProfileByOwnerUserId(input.ownerUserId);

    if (existing) {
      const [updated] = await db
        .update(businessProfiles)
        .set({
          ...(input.organizationId !== undefined ? { organizationId: input.organizationId } : {}),
          customerTrack: input.customerTrack,
          companyName: input.companyName,
          inn: input.inn,
          legalEntityType: input.legalEntityType,
          website: input.website,
          industry: input.industry,
          businessDescription: input.businessDescription,
          businessModel: input.businessModel,
          activities: input.activities,
          productsAndServices: input.productsAndServices,
          clientCategories: input.clientCategories,
          geography: input.geography,
          ...(input.employeeRange !== undefined ? { employeeRange: input.employeeRange } : {}),
          ...(input.locationsCount !== undefined ? { locationsCount: input.locationsCount } : {}),
          lastDeepSearch: input.lastDeepSearch,
          updatedAt: now,
        })
        .where(eq(businessProfiles.id, existing.id))
        .returning();

      if (!updated) {
        throw new Error('Failed to update business profile');
      }
      return mapProfileRow(updated);
    }

    const [created] = await db
      .insert(businessProfiles)
      .values({
        ownerUserId: input.ownerUserId,
        organizationId: input.organizationId ?? null,
        customerTrack: input.customerTrack,
        companyName: input.companyName,
        inn: input.inn,
        legalEntityType: input.legalEntityType,
        website: input.website,
        industry: input.industry,
        businessDescription: input.businessDescription,
        businessModel: input.businessModel,
        activities: input.activities,
        productsAndServices: input.productsAndServices,
        clientCategories: input.clientCategories,
        geography: input.geography,
        employeeRange: input.employeeRange ?? null,
        locationsCount: input.locationsCount ?? null,
        lastDeepSearch: input.lastDeepSearch,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new Error('Failed to create business profile');
    }

    await db.insert(businessMembers).values({
      businessProfileId: created.id,
      userId: input.ownerUserId,
      memberRole: 'owner',
      position: input.ownerPosition ?? null,
      createdAt: now,
    });

    return mapProfileRow(created);
  }

  async updateProfile(profileId: string, patch: UpdateProfilePatch): Promise<BusinessProfile> {
    const [updated] = await getDb()
      .update(businessProfiles)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(eq(businessProfiles.id, profileId))
      .returning();

    if (!updated) {
      throw new Error('Failed to update business profile');
    }

    return mapProfileRow(updated);
  }

  async updateMemberPosition(
    profileId: string,
    userId: string,
    position: string | null,
  ): Promise<BusinessMember | null> {
    const [updated] = await getDb()
      .update(businessMembers)
      .set({ position })
      .where(
        and(eq(businessMembers.businessProfileId, profileId), eq(businessMembers.userId, userId)),
      )
      .returning();

    return updated ? mapMemberRow(updated) : null;
  }

  async replaceSystems(
    profileId: string,
    systems: ReplaceSystemInput[],
  ): Promise<BusinessSystem[]> {
    const db = getDb();
    await db.delete(businessSystems).where(eq(businessSystems.businessProfileId, profileId));

    if (systems.length === 0) {
      return [];
    }

    const now = new Date();
    const inserted = await db
      .insert(businessSystems)
      .values(
        systems.map((item) => ({
          businessProfileId: profileId,
          name: item.name,
          category: item.category,
          usageStatus: item.usageStatus,
          purpose: item.purpose,
          updatedAt: now,
        })),
      )
      .returning();

    return inserted.map(mapSystemRow);
  }

  async listRequestsByProfileId(profileId: string): Promise<BusinessRequest[]> {
    const rows = await getDb()
      .select()
      .from(businessRequests)
      .where(eq(businessRequests.businessProfileId, profileId))
      .orderBy(desc(businessRequests.createdAt));

    return rows.map(mapRequestRow);
  }

  async findRequestById(requestId: string): Promise<BusinessRequest | null> {
    const [row] = await getDb()
      .select()
      .from(businessRequests)
      .where(eq(businessRequests.id, requestId))
      .limit(1);

    return row ? mapRequestRow(row) : null;
  }

  async createRequest(input: CreateBusinessRequestRecordInput): Promise<BusinessRequest> {
    const now = new Date();
    const [row] = await getDb()
      .insert(businessRequests)
      .values({
        businessProfileId: input.businessProfileId,
        createdByUserId: input.createdByUserId,
        sourceProjectId: input.sourceProjectId ?? null,
        preselectedContractorId: input.preselectedContractorId ?? null,
        rawQuery: input.rawQuery,
        requestType: input.requestType,
        desiredOutcome: input.desiredOutcome,
        status: input.status ?? 'draft',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to create business request');
    }

    return mapRequestRow(row);
  }

  async updateRequest(
    requestId: string,
    patch: UpdateBusinessRequestPatch,
  ): Promise<BusinessRequest | null> {
    const [row] = await getDb()
      .update(businessRequests)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(eq(businessRequests.id, requestId))
      .returning();

    return row ? mapRequestRow(row) : null;
  }

  async createDocument(input: CreateBusinessDocumentRecordInput): Promise<BusinessDocument> {
    const now = new Date();
    const [row] = await getDb()
      .insert(businessDocuments)
      .values({
        ...(input.id ? { id: input.id } : {}),
        businessProfileId: input.businessProfileId,
        businessRequestId: input.businessRequestId ?? null,
        uploadedByUserId: input.uploadedByUserId,
        kind: input.kind,
        originalName: input.originalName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        storageBucket: input.storageBucket,
        storageKey: input.storageKey,
        extractedText: input.extractedText,
        extractedCharCount: input.extractedCharCount,
        extractionStatus: input.extractionStatus,
        createdAt: now,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to create business document');
    }

    return toPublicDocument(mapDocumentRow(row));
  }

  async listDocumentsByProfileId(
    profileId: string,
    businessRequestId?: string,
  ): Promise<StoredBusinessDocument[]> {
    const condition = businessRequestId
      ? and(
          eq(businessDocuments.businessProfileId, profileId),
          eq(businessDocuments.businessRequestId, businessRequestId),
        )
      : eq(businessDocuments.businessProfileId, profileId);

    const rows = await getDb()
      .select()
      .from(businessDocuments)
      .where(condition)
      .orderBy(desc(businessDocuments.createdAt));

    return rows.map(mapDocumentRow);
  }

  async findDocumentById(documentId: string): Promise<StoredBusinessDocument | null> {
    const [row] = await getDb()
      .select()
      .from(businessDocuments)
      .where(eq(businessDocuments.id, documentId))
      .limit(1);

    return row ? mapDocumentRow(row) : null;
  }

  async deleteDocument(documentId: string): Promise<boolean> {
    const deleted = await getDb()
      .delete(businessDocuments)
      .where(eq(businessDocuments.id, documentId))
      .returning({ id: businessDocuments.id });

    return deleted.length > 0;
  }

  async appendInteractions(
    items: CreateInteractionRecordInput[],
  ): Promise<InteractionHistoryItem[]> {
    if (items.length === 0) {
      return [];
    }

    const now = new Date();
    const rows = await getDb()
      .insert(businessInteractions)
      .values(
        items.map((item) => ({
          businessProfileId: item.businessProfileId,
          userId: item.userId,
          businessRequestId: item.businessRequestId ?? null,
          actionType: item.actionType,
          summary: item.summary,
          payload: item.payload,
          createdAt: now,
        })),
      )
      .returning();

    return rows.map(mapInteractionRow);
  }
}

export class InMemoryBusinessProfileRepository implements BusinessProfileRepository {
  private readonly profilesById = new Map<string, BusinessProfile>();
  private readonly profileIdByOwner = new Map<string, string>();
  private readonly members = new Map<string, BusinessMember>();
  private readonly systemsByProfileId = new Map<string, BusinessSystem[]>();
  private readonly documentsById = new Map<string, StoredBusinessDocument>();
  private readonly requestsByProfileId = new Map<string, BusinessRequest[]>();
  private readonly interactionsByProfileId = new Map<string, InteractionHistoryItem[]>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.profilesById.clear();
    this.profileIdByOwner.clear();
    this.members.clear();
    this.systemsByProfileId.clear();
    this.documentsById.clear();
    this.requestsByProfileId.clear();
    this.interactionsByProfileId.clear();

    const seed = buildDemoBusinessProfileSeed();
    const profile: BusinessProfile = {
      id: seed.profile.id,
      ownerUserId: seed.profile.ownerUserId,
      organizationId: seed.profile.organizationId ?? null,
      customerTrack: normalizeCustomerTrack(seed.profile.customerTrack),
      companyName: seed.profile.companyName,
      inn: seed.profile.inn ?? null,
      legalEntityType: seed.profile.legalEntityType ?? null,
      website: seed.profile.website ?? null,
      industry: structuredClone(seed.profile.industry),
      businessDescription: structuredClone(seed.profile.businessDescription),
      businessModel: structuredClone(seed.profile.businessModel),
      activities: structuredClone(seed.profile.activities),
      productsAndServices: structuredClone(seed.profile.productsAndServices),
      clientCategories: structuredClone(seed.profile.clientCategories),
      geography: structuredClone(seed.profile.geography),
      employeeRange: seed.profile.employeeRange ?? null,
      locationsCount: seed.profile.locationsCount ?? null,
      lastDeepSearch: structuredClone(seed.profile.lastDeepSearch ?? null),
      createdAt: seed.profile.createdAt.toISOString(),
      updatedAt: seed.profile.updatedAt.toISOString(),
    };

    this.profilesById.set(profile.id, profile);
    this.profileIdByOwner.set(profile.ownerUserId, profile.id);

    const member: BusinessMember = {
      id: seed.member.id,
      businessProfileId: seed.member.businessProfileId,
      userId: seed.member.userId,
      memberRole: seed.member.memberRole ?? 'owner',
      position: seed.member.position ?? null,
      createdAt: seed.member.createdAt.toISOString(),
    };
    this.members.set(`${member.businessProfileId}:${member.userId}`, member);

    this.systemsByProfileId.set(
      profile.id,
      seed.systems.map((sys) => ({
        id: sys.id,
        businessProfileId: sys.businessProfileId,
        name: sys.name,
        category: sys.category,
        usageStatus: sys.usageStatus,
        purpose: sys.purpose ?? null,
        updatedAt: sys.updatedAt.toISOString(),
      })),
    );

    this.requestsByProfileId.set(
      profile.id,
      seed.requests.map((req) => ({
        id: req.id,
        businessProfileId: req.businessProfileId,
        createdByUserId: req.createdByUserId,
        sourceProjectId: req.sourceProjectId ?? null,
        preselectedContractorId: req.preselectedContractorId ?? null,
        rawQuery: req.rawQuery,
        requestType: req.requestType,
        identifiedProblem: req.identifiedProblem ?? null,
        rootCauses: req.rootCauses ?? null,
        desiredOutcome: req.desiredOutcome ?? null,
        diagnosticSummary: req.diagnosticSummary ?? null,
        recommendedSolution: req.recommendedSolution ?? null,
        selectedSolution: req.selectedSolution ?? null,
        status: req.status ?? 'draft',
        createdAt: req.createdAt.toISOString(),
        updatedAt: req.updatedAt.toISOString(),
      })),
    );

    this.interactionsByProfileId.set(
      profile.id,
      [...seed.interactions]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((item) => ({
          id: item.id,
          businessProfileId: item.businessProfileId,
          userId: item.userId,
          businessRequestId: item.businessRequestId ?? null,
          actionType: item.actionType,
          summary: item.summary,
          payload: structuredClone(item.payload ?? {}),
          createdAt: item.createdAt.toISOString(),
        })),
    );
  }

  async findProfileByOwnerUserId(ownerUserId: string): Promise<BusinessProfile | null> {
    const profileId = this.profileIdByOwner.get(ownerUserId);
    if (!profileId) return null;
    const profile = this.profilesById.get(profileId);
    return profile ? structuredClone(profile) : null;
  }

  async getWorkspaceByUserId(userId: string): Promise<BusinessWorkspaceResponse> {
    const profile = await this.findProfileByOwnerUserId(userId);
    if (!profile) {
      return {
        profile: null,
        member: null,
        systems: [],
        documents: [],
        requests: [],
        recentInteractions: [],
      };
    }

    const member = this.members.get(`${profile.id}:${userId}`) ?? null;
    const systems = this.systemsByProfileId.get(profile.id) ?? [];
    const documents = (await this.listDocumentsByProfileId(profile.id)).map(toPublicDocument);
    const requests = this.requestsByProfileId.get(profile.id) ?? [];
    const interactions = (this.interactionsByProfileId.get(profile.id) ?? []).slice(
      0,
      MAX_RECENT_INTERACTIONS,
    );

    return {
      profile,
      member: member ? structuredClone(member) : null,
      systems: structuredClone(systems),
      documents: structuredClone(documents),
      requests: structuredClone(requests),
      recentInteractions: structuredClone(interactions),
    };
  }

  async upsertProfileWithOwner(input: UpsertProfileInput): Promise<BusinessProfile> {
    const nowIso = new Date().toISOString();
    const existingId = this.profileIdByOwner.get(input.ownerUserId);

    if (existingId) {
      const existing = this.profilesById.get(existingId);
      if (!existing) {
        throw new Error('Corrupted in-memory profile index');
      }
      const updated: BusinessProfile = {
        ...existing,
        ...(input.organizationId !== undefined ? { organizationId: input.organizationId } : {}),
        customerTrack: input.customerTrack,
        companyName: input.companyName,
        inn: input.inn,
        legalEntityType: input.legalEntityType,
        website: input.website,
        industry: structuredClone(input.industry),
        businessDescription: structuredClone(input.businessDescription),
        businessModel: structuredClone(input.businessModel),
        activities: structuredClone(input.activities),
        productsAndServices: structuredClone(input.productsAndServices),
        clientCategories: structuredClone(input.clientCategories),
        geography: structuredClone(input.geography),
        ...(input.employeeRange !== undefined ? { employeeRange: input.employeeRange } : {}),
        ...(input.locationsCount !== undefined ? { locationsCount: input.locationsCount } : {}),
        lastDeepSearch: structuredClone(input.lastDeepSearch),
        updatedAt: nowIso,
      };
      this.profilesById.set(existingId, updated);
      return structuredClone(updated);
    }

    const profileId = randomUUID();
    const profile: BusinessProfile = {
      id: profileId,
      ownerUserId: input.ownerUserId,
      organizationId: input.organizationId ?? null,
      customerTrack: input.customerTrack,
      companyName: input.companyName,
      inn: input.inn,
      legalEntityType: input.legalEntityType,
      website: input.website,
      industry: structuredClone(input.industry),
      businessDescription: structuredClone(input.businessDescription),
      businessModel: structuredClone(input.businessModel),
      activities: structuredClone(input.activities),
      productsAndServices: structuredClone(input.productsAndServices),
      clientCategories: structuredClone(input.clientCategories),
      geography: structuredClone(input.geography),
      employeeRange: input.employeeRange ?? null,
      locationsCount: input.locationsCount ?? null,
      lastDeepSearch: structuredClone(input.lastDeepSearch),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.profilesById.set(profileId, profile);
    this.profileIdByOwner.set(input.ownerUserId, profileId);

    const member: BusinessMember = {
      id: randomUUID(),
      businessProfileId: profileId,
      userId: input.ownerUserId,
      memberRole: 'owner',
      position: input.ownerPosition ?? null,
      createdAt: nowIso,
    };
    this.members.set(`${profileId}:${input.ownerUserId}`, member);
    this.systemsByProfileId.set(profileId, []);
    this.requestsByProfileId.set(profileId, []);
    this.interactionsByProfileId.set(profileId, []);

    return structuredClone(profile);
  }

  async updateProfile(profileId: string, patch: UpdateProfilePatch): Promise<BusinessProfile> {
    const existing = this.profilesById.get(profileId);
    if (!existing) {
      throw new Error('Business profile not found');
    }

    const updated: BusinessProfile = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.profilesById.set(profileId, structuredClone(updated));
    return structuredClone(updated);
  }

  async updateMemberPosition(
    profileId: string,
    userId: string,
    position: string | null,
  ): Promise<BusinessMember | null> {
    const key = `${profileId}:${userId}`;
    const existing = this.members.get(key);
    if (!existing) {
      return null;
    }
    const updated: BusinessMember = { ...existing, position };
    this.members.set(key, updated);
    return structuredClone(updated);
  }

  async replaceSystems(
    profileId: string,
    systems: ReplaceSystemInput[],
  ): Promise<BusinessSystem[]> {
    const nowIso = new Date().toISOString();
    const next: BusinessSystem[] = systems.map((item) => ({
      id: randomUUID(),
      businessProfileId: profileId,
      name: item.name,
      category: item.category,
      usageStatus: item.usageStatus,
      purpose: item.purpose,
      updatedAt: nowIso,
    }));
    this.systemsByProfileId.set(profileId, next);
    return structuredClone(next);
  }

  async listRequestsByProfileId(profileId: string): Promise<BusinessRequest[]> {
    return structuredClone(this.requestsByProfileId.get(profileId) ?? []);
  }

  async findRequestById(requestId: string): Promise<BusinessRequest | null> {
    for (const list of this.requestsByProfileId.values()) {
      const found = list.find((item) => item.id === requestId);
      if (found) {
        return structuredClone(found);
      }
    }
    return null;
  }

  async createRequest(input: CreateBusinessRequestRecordInput): Promise<BusinessRequest> {
    const nowIso = new Date().toISOString();
    const req: BusinessRequest = {
      id: randomUUID(),
      businessProfileId: input.businessProfileId,
      createdByUserId: input.createdByUserId,
      sourceProjectId: input.sourceProjectId ?? null,
      preselectedContractorId: input.preselectedContractorId ?? null,
      rawQuery: input.rawQuery,
      requestType: input.requestType,
      identifiedProblem: null,
      rootCauses: null,
      desiredOutcome: input.desiredOutcome,
      diagnosticSummary: null,
      recommendedSolution: null,
      selectedSolution: null,
      status: input.status ?? 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const list = this.requestsByProfileId.get(input.businessProfileId) ?? [];
    list.unshift(req);
    this.requestsByProfileId.set(input.businessProfileId, list);
    return structuredClone(req);
  }

  async updateRequest(
    requestId: string,
    patch: UpdateBusinessRequestPatch,
  ): Promise<BusinessRequest | null> {
    for (const [profileId, list] of this.requestsByProfileId.entries()) {
      const idx = list.findIndex((item) => item.id === requestId);
      if (idx !== -1) {
        const existing = list[idx];
        if (!existing) {
          return null;
        }
        const updated: BusinessRequest = {
          ...existing,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        list[idx] = updated;
        this.requestsByProfileId.set(profileId, list);
        return structuredClone(updated);
      }
    }
    return null;
  }

  async createDocument(input: CreateBusinessDocumentRecordInput): Promise<BusinessDocument> {
    const nowIso = new Date().toISOString();
    const doc: StoredBusinessDocument = {
      id: input.id ?? randomUUID(),
      businessProfileId: input.businessProfileId,
      businessRequestId: input.businessRequestId ?? null,
      uploadedByUserId: input.uploadedByUserId,
      kind: input.kind,
      originalName: input.originalName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      storageBucket: input.storageBucket,
      storageKey: input.storageKey,
      extractedText: input.extractedText,
      extractedTextPreview: input.extractedText
        ? input.extractedText.slice(0, DOCUMENT_PREVIEW_CHARS)
        : null,
      extractedCharCount: input.extractedCharCount,
      extractionStatus: input.extractionStatus,
      createdAt: nowIso,
    };
    this.documentsById.set(doc.id, structuredClone(doc));
    return structuredClone(toPublicDocument(doc));
  }

  async listDocumentsByProfileId(
    profileId: string,
    businessRequestId?: string,
  ): Promise<StoredBusinessDocument[]> {
    const list = Array.from(this.documentsById.values())
      .reverse()
      .filter((doc) => {
        if (doc.businessProfileId !== profileId) return false;
        if (businessRequestId && doc.businessRequestId !== businessRequestId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return structuredClone(list);
  }

  async findDocumentById(documentId: string): Promise<StoredBusinessDocument | null> {
    const doc = this.documentsById.get(documentId);
    return doc ? structuredClone(doc) : null;
  }

  async deleteDocument(documentId: string): Promise<boolean> {
    return this.documentsById.delete(documentId);
  }

  async appendInteractions(
    items: CreateInteractionRecordInput[],
  ): Promise<InteractionHistoryItem[]> {
    if (items.length === 0) return [];
    const nowIso = new Date().toISOString();
    const created: InteractionHistoryItem[] = [];

    for (const item of items) {
      const record: InteractionHistoryItem = {
        id: randomUUID(),
        businessProfileId: item.businessProfileId,
        userId: item.userId,
        businessRequestId: item.businessRequestId ?? null,
        actionType: item.actionType,
        summary: item.summary,
        payload: structuredClone(item.payload),
        createdAt: nowIso,
      };
      const list = this.interactionsByProfileId.get(item.businessProfileId) ?? [];
      list.unshift(record);
      this.interactionsByProfileId.set(item.businessProfileId, list);
      created.push(record);
    }

    return structuredClone(created);
  }
}

const inMemoryBusinessProfileRepository = new InMemoryBusinessProfileRepository();
let drizzleBusinessProfileRepository: DrizzleBusinessProfileRepository | null = null;

export function getBusinessProfileRepository(): BusinessProfileRepository {
  if (!config.DATABASE_URL) {
    return inMemoryBusinessProfileRepository;
  }

  if (!drizzleBusinessProfileRepository) {
    drizzleBusinessProfileRepository = new DrizzleBusinessProfileRepository();
  }

  return drizzleBusinessProfileRepository;
}

export function resetBusinessProfileRepository(): void {
  inMemoryBusinessProfileRepository.reset();
  resetInMemoryObjectStorageForTests();
}
