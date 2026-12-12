import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import { AppError } from '@api/core/errors';
import type { ContractorFullProfile, DocumentAccessLogEntry } from '@app/shared';
import { desc, eq, sql } from 'drizzle-orm';
import { type ContractorRecord, refresh } from './contractor.profile';
import {
  contractorDocumentAccessLogs as logs,
  contractorProfiles as profiles,
  toRow,
} from './contractor.schema';
import { contractorSeeds, ensureSeedDocuments, seedContractors } from './contractor.seed';

type Edit<T> = (record: ContractorRecord, others: ContractorFullProfile[]) => T;
interface ContractorRepository {
  list(): Promise<ContractorFullProfile[]>;
  find(id: string): Promise<ContractorFullProfile | null>;
  byOwner(userId: string): Promise<ContractorFullProfile | null>;
  provision(record: ContractorRecord): Promise<ContractorFullProfile>;
  edit<T>(id: string, edit: Edit<T>, upload?: DocumentAccessLogEntry): Promise<T>;
  log(entries: DocumentAccessLogEntry[]): Promise<void>;
  recent(): Promise<DocumentAccessLogEntry[]>;
}
export function missingProfile() {
  return new AppError('CONTRACTOR_NOT_FOUND', 'Профиль исполнителя не найден', 404);
}

export class InMemoryContractorRepository implements ContractorRepository {
  private records = new Map<string, ContractorRecord>();
  private entries: DocumentAccessLogEntry[] = [];
  private initialized?: Promise<void>;
  constructor() {
    this.reset();
  }
  reset() {
    this.records = new Map(contractorSeeds().map((record) => [record.profile.id, record]));
    this.entries = [];
    this.initialized = undefined;
  }
  private async init() {
    this.initialized ??= ensureSeedDocuments().catch((error) => {
      this.initialized = undefined;
      throw error;
    });
    await this.initialized;
  }
  async list() {
    await this.init();
    return structuredClone(Array.from(this.records.values(), (r) => r.profile));
  }
  async find(id: string) {
    await this.init();
    return structuredClone(this.records.get(id)?.profile ?? null);
  }
  async byOwner(userId: string) {
    for (const { profile } of this.records.values())
      if (profile.ownerUserId === userId) return structuredClone(profile);
    return null;
  }
  async provision(record: ContractorRecord) {
    for (const { profile } of this.records.values())
      if (profile.ownerUserId === record.profile.ownerUserId) return structuredClone(profile);
    this.records.set(record.profile.id, structuredClone(record));
    return record.profile;
  }
  async edit<T>(id: string, edit: Edit<T>, upload?: DocumentAccessLogEntry) {
    const record = structuredClone(this.records.get(id));
    if (!record) throw missingProfile();
    const result = edit(record, upload ? Array.from(this.records.values(), (r) => r.profile) : []);
    refresh(record);
    this.records.set(id, structuredClone(record));
    if (upload) this.entries.push(upload);
    return result;
  }
  async log(entries: DocumentAccessLogEntry[]) {
    this.entries.push(...structuredClone(entries));
  }
  async recent() {
    return structuredClone(this.entries.slice(-100).reverse());
  }
}

export class DrizzleContractorRepository implements ContractorRepository {
  private async db() {
    const db = getDb();
    const [first] = await db.select({ id: profiles.id }).from(profiles).limit(1);
    if (!first) await seedContractors(db);
    return db;
  }
  async list() {
    const db = await this.db();
    return (await db.select().from(profiles)).map((row) => ({
      ...row.details.profile,
      organizationId: row.details.profile.organizationId ?? row.organizationId ?? null,
    }));
  }
  async find(id: string) {
    const db = await this.db();
    const [row] = await db.select().from(profiles).where(eq(profiles.id, id));
    if (!row) return null;
    return {
      ...row.details.profile,
      organizationId: row.details.profile.organizationId ?? row.organizationId ?? null,
    };
  }
  async byOwner(userId: string) {
    const db = await this.db();
    const [row] = await db.select().from(profiles).where(eq(profiles.ownerUserId, userId));
    if (!row) return null;
    return {
      ...row.details.profile,
      organizationId: row.details.profile.organizationId ?? row.organizationId ?? null,
    };
  }
  async provision(record: ContractorRecord) {
    const db = await this.db();
    const owner = record.profile.ownerUserId;
    if (!owner) throw missingProfile();
    const [created] = await db
      .insert(profiles)
      .values(toRow(record))
      .onConflictDoNothing({ target: profiles.ownerUserId })
      .returning({ id: profiles.id });
    if (created) return record.profile;
    const profile = await this.byOwner(owner);
    if (!profile) throw missingProfile();
    return profile;
  }
  async edit<T>(id: string, edit: Edit<T>, upload?: DocumentAccessLogEntry) {
    const db = await this.db();
    return db.transaction(async (tx) => {
      // Serialize duplicate checks across contractors, without holding locks during S3 operations.
      if (upload)
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('contractor_document_upload'))`);
      const [row] = await tx.select().from(profiles).where(eq(profiles.id, id)).for('update');
      if (!row) throw missingProfile();
      const record = { ...row.details, stats: row.txStats };
      const others = upload
        ? (await tx.select({ details: profiles.details }).from(profiles)).map(
            (r) => r.details.profile,
          )
        : [];
      const result = edit(record, others);
      refresh(record);
      await tx.update(profiles).set(toRow(record)).where(eq(profiles.id, id));
      if (upload) await tx.insert(logs).values(upload);
      return result;
    });
  }
  async log(entries: DocumentAccessLogEntry[]) {
    await getDb().insert(logs).values(entries);
  }
  async recent() {
    return getDb().select().from(logs).orderBy(desc(logs.accessedAt)).limit(100);
  }
}

const memory = new InMemoryContractorRepository();
const postgres = new DrizzleContractorRepository();
export function getContractorRepository(): ContractorRepository {
  return config.DATABASE_URL ? postgres : memory;
}
export function resetContractorRepository(): void {
  memory.reset();
}
