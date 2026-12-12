import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import {
  type ExpertConclusion,
  type ExpertProfile,
  type ExpertQuestion,
  type ExpertRequestStatus,
  isExpertRequestActive,
} from '@app/shared';
import { eq } from 'drizzle-orm';
import {
  type ExpertRequestDetails,
  expertConclusions,
  expertProfiles,
  expertQuestions,
  expertRequests,
} from './expert.schema';
import { EXPERT_PROFILE_SEEDS } from './expert.seed';

export interface ExpertRepository {
  listProfiles(): Promise<ExpertProfile[]>;
  findProfileByUserId(userId: string): Promise<ExpertProfile | null>;
  saveProfile(profile: ExpertProfile): Promise<ExpertProfile>;
  listRequests(): Promise<ExpertRequestDetails[]>;
  listRequestsBySessionId(sessionId: string): Promise<ExpertRequestDetails[]>;
  findRequestById(requestId: string): Promise<ExpertRequestDetails | null>;
  saveRequest(request: ExpertRequestDetails): Promise<ExpertRequestDetails>;
  listQuestionsByRequestId(requestId: string): Promise<ExpertQuestion[]>;
  findQuestionById(questionId: string): Promise<ExpertQuestion | null>;
  saveQuestion(question: ExpertQuestion): Promise<ExpertQuestion>;
  listConclusionsByRequestId(requestId: string): Promise<ExpertConclusion[]>;
  findConclusionById(conclusionId: string): Promise<ExpertConclusion | null>;
  saveConclusion(conclusion: ExpertConclusion): Promise<ExpertConclusion>;
}

function countActiveRequests(
  requests: ReadonlyArray<{ assignedExpertUserId: string | null; status: string }>,
  expertUserId: string,
): number {
  return requests.filter(
    (request) =>
      request.assignedExpertUserId === expertUserId &&
      isExpertRequestActive(request.status as ExpertRequestStatus),
  ).length;
}

function withActiveRequestsCount(
  profile: ExpertProfile,
  activeRequestsCount: number,
): ExpertProfile {
  return { ...profile, activeRequestsCount };
}

function byUpdatedAtDesc(left: { updatedAt: string }, right: { updatedAt: string }): number {
  return right.updatedAt.localeCompare(left.updatedAt);
}

function byVersionDesc(left: ExpertConclusion, right: ExpertConclusion): number {
  return right.version - left.version || right.publishedAt.localeCompare(left.publishedAt);
}

export class DrizzleExpertRepository implements ExpertRepository {
  private async requestStatusRows(): Promise<
    Array<{ assignedExpertUserId: string | null; status: string }>
  > {
    return getDb()
      .select({
        assignedExpertUserId: expertRequests.assignedExpertUserId,
        status: expertRequests.status,
      })
      .from(expertRequests);
  }

  private mapProfile(
    row: typeof expertProfiles.$inferSelect,
    statusRows: ReadonlyArray<{ assignedExpertUserId: string | null; status: string }>,
  ): ExpertProfile {
    return withActiveRequestsCount(
      {
        ...row.details,
        admissionStatus: row.admissionStatus as ExpertProfile['admissionStatus'],
        availability: row.availability as ExpertProfile['availability'],
      },
      countActiveRequests(statusRows, row.userId),
    );
  }

  async listProfiles(): Promise<ExpertProfile[]> {
    const [rows, statusRows] = await Promise.all([
      getDb().select().from(expertProfiles),
      this.requestStatusRows(),
    ]);
    return rows.map((row) => this.mapProfile(row, statusRows));
  }

  async findProfileByUserId(userId: string): Promise<ExpertProfile | null> {
    const [row] = await getDb()
      .select()
      .from(expertProfiles)
      .where(eq(expertProfiles.userId, userId))
      .limit(1);
    if (!row) {
      return null;
    }
    return this.mapProfile(row, await this.requestStatusRows());
  }

  async saveProfile(profile: ExpertProfile): Promise<ExpertProfile> {
    const [row] = await getDb()
      .insert(expertProfiles)
      .values({
        userId: profile.userId,
        admissionStatus: profile.admissionStatus,
        availability: profile.availability,
        details: profile,
        createdAt: new Date(profile.createdAt),
        updatedAt: new Date(profile.updatedAt),
      })
      .onConflictDoUpdate({
        target: expertProfiles.userId,
        set: {
          admissionStatus: profile.admissionStatus,
          availability: profile.availability,
          details: profile,
          updatedAt: new Date(profile.updatedAt),
        },
      })
      .returning();
    if (!row) {
      return profile;
    }
    return this.mapProfile(row, await this.requestStatusRows());
  }

  async listRequests(): Promise<ExpertRequestDetails[]> {
    const rows = await getDb().select().from(expertRequests);
    return rows.map((row) => row.details).sort(byUpdatedAtDesc);
  }

  async listRequestsBySessionId(sessionId: string): Promise<ExpertRequestDetails[]> {
    const rows = await getDb()
      .select()
      .from(expertRequests)
      .where(eq(expertRequests.sessionId, sessionId));
    return rows.map((row) => row.details).sort(byUpdatedAtDesc);
  }

  async findRequestById(requestId: string): Promise<ExpertRequestDetails | null> {
    const [row] = await getDb()
      .select()
      .from(expertRequests)
      .where(eq(expertRequests.id, requestId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveRequest(request: ExpertRequestDetails): Promise<ExpertRequestDetails> {
    const [row] = await getDb()
      .insert(expertRequests)
      .values({
        id: request.id,
        requestNumber: request.requestNumber,
        sessionId: request.sessionId,
        businessProfileId: request.businessProfileId,
        customerUserId: request.customerUserId,
        assignedExpertUserId: request.assignedExpertUserId,
        status: request.status,
        details: request,
        createdAt: new Date(request.createdAt),
        updatedAt: new Date(request.updatedAt),
      })
      .onConflictDoUpdate({
        target: expertRequests.id,
        set: {
          requestNumber: request.requestNumber,
          sessionId: request.sessionId,
          businessProfileId: request.businessProfileId,
          customerUserId: request.customerUserId,
          assignedExpertUserId: request.assignedExpertUserId,
          status: request.status,
          details: request,
          updatedAt: new Date(request.updatedAt),
        },
      })
      .returning();
    return row?.details ?? request;
  }

  async listQuestionsByRequestId(requestId: string): Promise<ExpertQuestion[]> {
    const rows = await getDb()
      .select()
      .from(expertQuestions)
      .where(eq(expertQuestions.requestId, requestId));
    return rows
      .map((row) => row.details)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async findQuestionById(questionId: string): Promise<ExpertQuestion | null> {
    const [row] = await getDb()
      .select()
      .from(expertQuestions)
      .where(eq(expertQuestions.id, questionId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveQuestion(question: ExpertQuestion): Promise<ExpertQuestion> {
    const [row] = await getDb()
      .insert(expertQuestions)
      .values({
        id: question.id,
        requestId: question.requestId,
        expertUserId: question.expertUserId,
        status: question.status,
        details: question,
        createdAt: new Date(question.createdAt),
        updatedAt: new Date(question.answeredAt ?? question.createdAt),
      })
      .onConflictDoUpdate({
        target: expertQuestions.id,
        set: {
          status: question.status,
          details: question,
          updatedAt: new Date(question.answeredAt ?? question.createdAt),
        },
      })
      .returning();
    return row?.details ?? question;
  }

  async listConclusionsByRequestId(requestId: string): Promise<ExpertConclusion[]> {
    const rows = await getDb()
      .select()
      .from(expertConclusions)
      .where(eq(expertConclusions.requestId, requestId));
    return rows.map((row) => row.details).sort(byVersionDesc);
  }

  async findConclusionById(conclusionId: string): Promise<ExpertConclusion | null> {
    const [row] = await getDb()
      .select()
      .from(expertConclusions)
      .where(eq(expertConclusions.id, conclusionId))
      .limit(1);
    return row?.details ?? null;
  }

  async saveConclusion(conclusion: ExpertConclusion): Promise<ExpertConclusion> {
    const [row] = await getDb()
      .insert(expertConclusions)
      .values({
        id: conclusion.id,
        requestId: conclusion.requestId,
        expertUserId: conclusion.expertUserId,
        version: conclusion.version,
        publicationStatus: conclusion.publicationStatus,
        details: conclusion,
        createdAt: new Date(conclusion.publishedAt),
        updatedAt: new Date(conclusion.withdrawnAt ?? conclusion.publishedAt),
      })
      .onConflictDoUpdate({
        target: expertConclusions.id,
        set: {
          version: conclusion.version,
          publicationStatus: conclusion.publicationStatus,
          details: conclusion,
          updatedAt: new Date(conclusion.withdrawnAt ?? conclusion.publishedAt),
        },
      })
      .returning();
    return row?.details ?? conclusion;
  }
}

export class InMemoryExpertRepository implements ExpertRepository {
  private profilesByUserId = new Map<string, ExpertProfile>();
  private requestsById = new Map<string, ExpertRequestDetails>();
  private questionsById = new Map<string, ExpertQuestion>();
  private conclusionsById = new Map<string, ExpertConclusion>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.profilesByUserId = new Map(
      EXPERT_PROFILE_SEEDS.map((profile) => [profile.userId, structuredClone(profile)]),
    );
    this.requestsById = new Map();
    this.questionsById = new Map();
    this.conclusionsById = new Map();
  }

  private statusRows(): Array<{ assignedExpertUserId: string | null; status: string }> {
    return Array.from(this.requestsById.values()).map((request) => ({
      assignedExpertUserId: request.assignedExpertUserId,
      status: request.status,
    }));
  }

  async listProfiles(): Promise<ExpertProfile[]> {
    const statusRows = this.statusRows();
    return Array.from(this.profilesByUserId.values()).map((profile) =>
      withActiveRequestsCount(
        structuredClone(profile),
        countActiveRequests(statusRows, profile.userId),
      ),
    );
  }

  async findProfileByUserId(userId: string): Promise<ExpertProfile | null> {
    const profile = this.profilesByUserId.get(userId);
    if (!profile) {
      return null;
    }
    return withActiveRequestsCount(
      structuredClone(profile),
      countActiveRequests(this.statusRows(), userId),
    );
  }

  async saveProfile(profile: ExpertProfile): Promise<ExpertProfile> {
    this.profilesByUserId.set(profile.userId, structuredClone(profile));
    return withActiveRequestsCount(
      structuredClone(profile),
      countActiveRequests(this.statusRows(), profile.userId),
    );
  }

  async listRequests(): Promise<ExpertRequestDetails[]> {
    return Array.from(this.requestsById.values())
      .map((request) => structuredClone(request))
      .sort(byUpdatedAtDesc);
  }

  async listRequestsBySessionId(sessionId: string): Promise<ExpertRequestDetails[]> {
    return Array.from(this.requestsById.values())
      .filter((request) => request.sessionId === sessionId)
      .map((request) => structuredClone(request))
      .sort(byUpdatedAtDesc);
  }

  async findRequestById(requestId: string): Promise<ExpertRequestDetails | null> {
    const request = this.requestsById.get(requestId);
    return request ? structuredClone(request) : null;
  }

  async saveRequest(request: ExpertRequestDetails): Promise<ExpertRequestDetails> {
    this.requestsById.set(request.id, structuredClone(request));
    return structuredClone(request);
  }

  async listQuestionsByRequestId(requestId: string): Promise<ExpertQuestion[]> {
    return Array.from(this.questionsById.values())
      .filter((question) => question.requestId === requestId)
      .map((question) => structuredClone(question))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async findQuestionById(questionId: string): Promise<ExpertQuestion | null> {
    const question = this.questionsById.get(questionId);
    return question ? structuredClone(question) : null;
  }

  async saveQuestion(question: ExpertQuestion): Promise<ExpertQuestion> {
    this.questionsById.set(question.id, structuredClone(question));
    return structuredClone(question);
  }

  async listConclusionsByRequestId(requestId: string): Promise<ExpertConclusion[]> {
    return Array.from(this.conclusionsById.values())
      .filter((conclusion) => conclusion.requestId === requestId)
      .map((conclusion) => structuredClone(conclusion))
      .sort(byVersionDesc);
  }

  async findConclusionById(conclusionId: string): Promise<ExpertConclusion | null> {
    const conclusion = this.conclusionsById.get(conclusionId);
    return conclusion ? structuredClone(conclusion) : null;
  }

  async saveConclusion(conclusion: ExpertConclusion): Promise<ExpertConclusion> {
    this.conclusionsById.set(conclusion.id, structuredClone(conclusion));
    return structuredClone(conclusion);
  }
}

const inMemoryExpertRepository = new InMemoryExpertRepository();
let drizzleExpertRepository: DrizzleExpertRepository | null = null;

export function getExpertRepository(): ExpertRepository {
  if (!config.DATABASE_URL) {
    return inMemoryExpertRepository;
  }
  if (!drizzleExpertRepository) {
    drizzleExpertRepository = new DrizzleExpertRepository();
  }
  return drizzleExpertRepository;
}

export function resetExpertRepository(): void {
  inMemoryExpertRepository.reset();
}
