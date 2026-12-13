import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import { AppError } from '@api/core/errors';
import type { DealMaterial, ProjectDeal } from '@app/shared';
import { eq } from 'drizzle-orm';
import { type ProjectDealRow, projectDeals, type StoredProjectDeal } from './deals.schema';
import { DEMO_PROJECT_DEALS } from './deals.seed';

export interface DealsRepository {
  listDeals(): Promise<StoredProjectDeal[]>;
  findDealById(dealId: string): Promise<StoredProjectDeal | null>;
  saveDeal(deal: StoredProjectDeal): Promise<StoredProjectDeal>;
  appendDealMaterial(dealId: string, material: DealMaterial): Promise<void>;
}

export function toPublicDeal(deal: StoredProjectDeal): ProjectDeal {
  const { hidden: _hidden, ...publicDeal } = deal;
  return publicDeal;
}

function mapRow(row: ProjectDealRow): StoredProjectDeal {
  return row.details;
}

export class DrizzleDealsRepository implements DealsRepository {
  async listDeals(): Promise<StoredProjectDeal[]> {
    const rows = await getDb().select().from(projectDeals);
    return rows.map(mapRow);
  }

  async findDealById(dealId: string): Promise<StoredProjectDeal | null> {
    const [row] = await getDb()
      .select()
      .from(projectDeals)
      .where(eq(projectDeals.id, dealId))
      .limit(1);
    return row?.details ?? null;
  }

  async appendDealMaterial(dealId: string, material: DealMaterial): Promise<void> {
    await getDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(projectDeals)
        .where(eq(projectDeals.id, dealId))
        .for('update');
      if (!row) throw new AppError('DEAL_NOT_FOUND', 'Сделка не найдена', 404);
      await tx
        .update(projectDeals)
        .set({
          details: { ...row.details, materials: [...(row.details.materials ?? []), material] },
        })
        .where(eq(projectDeals.id, dealId));
    });
  }

  async saveDeal(deal: StoredProjectDeal): Promise<StoredProjectDeal> {
    const [row] = await getDb()
      .insert(projectDeals)
      .values({
        id: deal.id,
        sessionId: deal.sessionId,
        businessProfileId: deal.businessProfileId,
        customerUserId: deal.customerUserId,
        contractorId: deal.contractorId,
        contractorOwnerUserId: deal.contractorOwnerUserId,
        details: deal,
        createdAt: new Date(deal.createdAt),
        updatedAt: new Date(deal.updatedAt),
      })
      .onConflictDoUpdate({
        target: projectDeals.id,
        set: { details: deal, updatedAt: new Date(deal.updatedAt) },
      })
      .returning();
    return row?.details ?? deal;
  }
}

export class InMemoryDealsRepository implements DealsRepository {
  private dealsById = new Map<string, StoredProjectDeal>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.dealsById = new Map(DEMO_PROJECT_DEALS.map((deal) => [deal.id, structuredClone(deal)]));
  }

  async listDeals(): Promise<StoredProjectDeal[]> {
    return Array.from(this.dealsById.values()).map((deal) => structuredClone(deal));
  }

  async findDealById(dealId: string): Promise<StoredProjectDeal | null> {
    const deal = this.dealsById.get(dealId);
    return deal ? structuredClone(deal) : null;
  }

  async appendDealMaterial(dealId: string, material: DealMaterial): Promise<void> {
    const deal = await this.findDealById(dealId);
    if (!deal) throw new AppError('DEAL_NOT_FOUND', 'Сделка не найдена', 404);
    await this.saveDeal({ ...deal, materials: [...(deal.materials ?? []), material] });
  }

  async saveDeal(deal: StoredProjectDeal): Promise<StoredProjectDeal> {
    this.dealsById.set(deal.id, structuredClone(deal));
    return structuredClone(deal);
  }
}

const inMemoryDealsRepository = new InMemoryDealsRepository();
let drizzleDealsRepository: DrizzleDealsRepository | null = null;

export function getDealsRepository(): DealsRepository {
  if (!config.DATABASE_URL) {
    return inMemoryDealsRepository;
  }
  if (!drizzleDealsRepository) {
    drizzleDealsRepository = new DrizzleDealsRepository();
  }
  return drizzleDealsRepository;
}

export function resetDealsRepository(): void {
  inMemoryDealsRepository.reset();
}
