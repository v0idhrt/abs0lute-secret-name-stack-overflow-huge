import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import type { CustomerProfile, ExecutorProfile, UserRole } from '@app/shared';
import { eq } from 'drizzle-orm';
import { hashPassword } from './auth.crypto';
import { users } from './auth.schema';
import { demoUserSeeds, normalizeEmail } from './auth.seed';

export interface StoredAuthUser {
  id: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  isDemo: boolean;
  customerProfile: CustomerProfile | null;
  executorProfile: ExecutorProfile | null;
  createdAt: Date;
}

export interface CreateAuthUserInput {
  email: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  isDemo?: boolean;
  customerProfile?: CustomerProfile | null;
  executorProfile?: ExecutorProfile | null;
}

export interface AuthRepository {
  findByEmail(email: string): Promise<StoredAuthUser | null>;
  findById(id: string): Promise<StoredAuthUser | null>;
  create(input: CreateAuthUserInput): Promise<StoredAuthUser>;
}

export class DrizzleAuthRepository implements AuthRepository {
  async findByEmail(email: string): Promise<StoredAuthUser | null> {
    const [row] = await getDb()
      .select()
      .from(users)
      .where(eq(users.email, normalizeEmail(email)))
      .limit(1);

    return row ?? null;
  }

  async findById(id: string): Promise<StoredAuthUser | null> {
    const [row] = await getDb().select().from(users).where(eq(users.id, id)).limit(1);
    return row ?? null;
  }

  async create(input: CreateAuthUserInput): Promise<StoredAuthUser> {
    const [row] = await getDb()
      .insert(users)
      .values({
        email: normalizeEmail(input.email),
        passwordHash: input.passwordHash,
        role: input.role,
        fullName: input.fullName,
        isDemo: input.isDemo ?? false,
        customerProfile: input.customerProfile ?? null,
        executorProfile: input.executorProfile ?? null,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to create auth user');
    }

    return row;
  }
}

let demoUsersTemplate: StoredAuthUser[] | null = null;

function getDemoUsersTemplate(): StoredAuthUser[] {
  if (!demoUsersTemplate) {
    const createdAt = new Date();
    demoUsersTemplate = demoUserSeeds.map((seed) => ({
      id: seed.id,
      email: normalizeEmail(seed.email),
      passwordHash: hashPassword(seed.demoPassword),
      role: seed.role,
      fullName: seed.fullName,
      isDemo: true,
      customerProfile: seed.customerProfile ?? null,
      executorProfile: seed.executorProfile ?? null,
      createdAt,
    }));
  }

  return demoUsersTemplate;
}

export class InMemoryAuthRepository implements AuthRepository {
  private readonly store = new Map<string, StoredAuthUser>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.store.clear();
    for (const user of getDemoUsersTemplate()) {
      this.store.set(user.id, { ...user });
    }
  }

  async findByEmail(email: string): Promise<StoredAuthUser | null> {
    const normalized = normalizeEmail(email);
    for (const user of this.store.values()) {
      if (user.email === normalized) {
        return user;
      }
    }
    return null;
  }

  async findById(id: string): Promise<StoredAuthUser | null> {
    return this.store.get(id) ?? null;
  }

  async create(input: CreateAuthUserInput): Promise<StoredAuthUser> {
    const user: StoredAuthUser = {
      id: randomUUID(),
      email: normalizeEmail(input.email),
      passwordHash: input.passwordHash,
      role: input.role,
      fullName: input.fullName,
      isDemo: input.isDemo ?? false,
      customerProfile: input.customerProfile ?? null,
      executorProfile: input.executorProfile ?? null,
      createdAt: new Date(),
    };

    this.store.set(user.id, user);
    return user;
  }
}

const inMemoryAuthRepository = new InMemoryAuthRepository();
let drizzleAuthRepository: DrizzleAuthRepository | null = null;

/**
 * Uses PostgreSQL whenever `DATABASE_URL` is configured, otherwise falls back to
 * the shared in-memory singleton (Vitest and offline demo mode).
 */
export function getAuthRepository(): AuthRepository {
  if (!config.DATABASE_URL) {
    return inMemoryAuthRepository;
  }

  if (!drizzleAuthRepository) {
    drizzleAuthRepository = new DrizzleAuthRepository();
  }

  return drizzleAuthRepository;
}

export function resetAuthRepository(): void {
  inMemoryAuthRepository.reset();
}
