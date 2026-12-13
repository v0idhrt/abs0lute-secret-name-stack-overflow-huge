import { randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { getDb } from '@api/core/db';
import {
  type CustomerPreferences,
  type CustomerProfile,
  DEFAULT_CUSTOMER_PREFERENCES,
  type ExecutorProfile,
  type UserRole,
} from '@app/shared';
import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { hashPassword } from './auth.crypto';
import { authRefreshTokens, users } from './auth.schema';
import { demoUserSeeds, normalizeEmail } from './auth.seed';
import { resetPhoneVerificationCodesForTests } from './phone-codes';
import { resetPhoneOtp } from './phone-otp';

export interface StoredAuthUser {
  id: string;
  phone: string | null;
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
  phone?: string | null;
  email: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  isDemo?: boolean;
  customerProfile?: CustomerProfile | null;
  executorProfile?: ExecutorProfile | null;
}

export interface UpdateAuthRolesAndProfilesPatch {
  role?: UserRole;

  customerProfile?: CustomerProfile | null;
  executorProfile?: ExecutorProfile | null;
}

export interface CustomerAccountPatch {
  fullName?: string;
  email?: string;
  fields: Partial<Pick<CustomerProfile, 'position' | 'contactEmail'>>;
  preferences: Partial<CustomerPreferences>;
}

export interface StoredRefreshToken {
  id: string;
  userId: string;
  tokenHash: string;
  activeRole: UserRole;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
  createdAt: Date;
}

export interface CreateRefreshTokenInput {
  id: string;
  userId: string;
  tokenHash: string;
  activeRole: UserRole;
  expiresAt: Date;
}

export interface RotateRefreshTokenInput {
  currentTokenId: string;
  next: CreateRefreshTokenInput;
}

export interface AuthRepository {
  findByPhone(phone: string): Promise<StoredAuthUser | null>;
  findByEmail(email: string): Promise<StoredAuthUser | null>;
  findById(id: string): Promise<StoredAuthUser | null>;
  listByRole(role: UserRole): Promise<StoredAuthUser[]>;
  updateContacts(id: string, fullName: string, email: string): Promise<void>;
  patchCustomerAccount(id: string, patch: CustomerAccountPatch): Promise<StoredAuthUser>;
  appendReadNotificationIds(id: string, ids: string[]): Promise<void>;
  updateRolesAndProfiles(
    id: string,
    patch: UpdateAuthRolesAndProfilesPatch,
  ): Promise<StoredAuthUser>;
  create(input: CreateAuthUserInput): Promise<StoredAuthUser>;
  createRefreshToken(input: CreateRefreshTokenInput): Promise<StoredRefreshToken>;
  findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null>;
  rotateRefreshToken(input: RotateRefreshTokenInput): Promise<StoredRefreshToken>;
  revokeRefreshTokenByHash(tokenHash: string): Promise<boolean>;
  revokeAllUserRefreshTokens(userId: string): Promise<void>;
}

export class DrizzleAuthRepository implements AuthRepository {
  async findByPhone(phone: string): Promise<StoredAuthUser | null> {
    const [row] = await getDb().select().from(users).where(eq(users.phone, phone)).limit(1);
    return row ?? null;
  }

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

  async listByRole(role: UserRole): Promise<StoredAuthUser[]> {
    if (role === 'executor') {
      return getDb()
        .select()
        .from(users)
        .where(or(eq(users.role, 'executor'), isNotNull(users.executorProfile)));
    }
    if (role === 'customer') {
      return getDb()
        .select()
        .from(users)
        .where(or(eq(users.role, 'customer'), isNotNull(users.customerProfile)));
    }
    return getDb().select().from(users).where(eq(users.role, role));
  }

  async updateContacts(id: string, fullName: string, email: string) {
    await getDb().update(users).set({ fullName, email }).where(eq(users.id, id));
  }

  async patchCustomerAccount(id: string, patch: CustomerAccountPatch): Promise<StoredAuthUser> {
    const profile = users.customerProfile;
    const [row] = await getDb()
      .update(users)
      .set({
        fullName: patch.fullName,
        email: patch.email,
        customerProfile: sql`jsonb_set(
        ${profile} || ${JSON.stringify(patch.fields)}::jsonb, '{preferences}',
        ${JSON.stringify(DEFAULT_CUSTOMER_PREFERENCES)}::jsonb
          || coalesce(${profile}->'preferences', '{}'::jsonb)
          || ${JSON.stringify(patch.preferences)}::jsonb
      )`,
      })
      .where(eq(users.id, id))
      .returning();
    if (!row) throw new Error('Auth user not found');
    return row;
  }

  async appendReadNotificationIds(id: string, ids: string[]): Promise<void> {
    const profile = users.customerProfile;
    const previous = sql`coalesce(${profile}->'preferences', ${JSON.stringify(DEFAULT_CUSTOMER_PREFERENCES)}::jsonb)`;
    await getDb()
      .update(users)
      .set({
        customerProfile: sql`jsonb_set(${profile}, '{preferences}', ${previous} || jsonb_build_object(
        'readNotificationIds',
        (select coalesce(jsonb_agg(value order by last_position), '[]'::jsonb) from (
          select value, max(position) as last_position
          from jsonb_array_elements_text(coalesce(${previous}->'readNotificationIds', '[]'::jsonb) || ${JSON.stringify(ids)}::jsonb)
            with ordinality as item(value, position)
          group by value order by last_position desc limit 10000
        ) recent)
      ))`,
      })
      .where(eq(users.id, id));
  }

  async updateRolesAndProfiles(
    id: string,
    patch: UpdateAuthRolesAndProfilesPatch,
  ): Promise<StoredAuthUser> {
    const [row] = await getDb()
      .update(users)
      .set({
        ...(patch.role !== undefined ? { role: patch.role } : {}),

        ...(patch.customerProfile !== undefined ? { customerProfile: patch.customerProfile } : {}),
        ...(patch.executorProfile !== undefined ? { executorProfile: patch.executorProfile } : {}),
      })
      .where(eq(users.id, id))
      .returning();

    if (!row) {
      throw new Error('Failed to update auth user role/profile');
    }

    return row;
  }
  async create(input: CreateAuthUserInput): Promise<StoredAuthUser> {
    const [row] = await getDb()
      .insert(users)
      .values({
        email: normalizeEmail(input.email),
        phone: input.phone ?? null,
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

  async createRefreshToken(input: CreateRefreshTokenInput): Promise<StoredRefreshToken> {
    const [row] = await getDb()
      .insert(authRefreshTokens)
      .values({
        id: input.id,
        userId: input.userId,
        tokenHash: input.tokenHash,
        activeRole: input.activeRole,
        expiresAt: input.expiresAt,
      })
      .returning();

    if (!row) {
      throw new Error('Failed to create refresh token');
    }

    return row;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null> {
    const [row] = await getDb()
      .select()
      .from(authRefreshTokens)
      .where(eq(authRefreshTokens.tokenHash, tokenHash))
      .limit(1);

    return row ?? null;
  }

  async rotateRefreshToken(input: RotateRefreshTokenInput): Promise<StoredRefreshToken> {
    return getDb().transaction(async (tx) => {
      const [revoked] = await tx
        .update(authRefreshTokens)
        .set({ revokedAt: new Date(), replacedByTokenId: input.next.id })
        .where(
          and(eq(authRefreshTokens.id, input.currentTokenId), isNull(authRefreshTokens.revokedAt)),
        )
        .returning({ id: authRefreshTokens.id });

      if (!revoked) {
        throw new Error('Refresh token was already rotated or revoked');
      }

      const [row] = await tx
        .insert(authRefreshTokens)
        .values({
          id: input.next.id,
          userId: input.next.userId,
          tokenHash: input.next.tokenHash,
          activeRole: input.next.activeRole,
          expiresAt: input.next.expiresAt,
        })
        .returning();

      if (!row) {
        throw new Error('Failed to rotate refresh token');
      }

      return row;
    });
  }

  async revokeRefreshTokenByHash(tokenHash: string): Promise<boolean> {
    const rows = await getDb()
      .update(authRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(authRefreshTokens.tokenHash, tokenHash), isNull(authRefreshTokens.revokedAt)))
      .returning({ id: authRefreshTokens.id });

    return rows.length > 0;
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    await getDb()
      .update(authRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(authRefreshTokens.userId, userId), isNull(authRefreshTokens.revokedAt)));
  }
}

let demoUsersTemplate: StoredAuthUser[] | null = null;

function getDemoUsersTemplate(): StoredAuthUser[] {
  if (!demoUsersTemplate) {
    const createdAt = new Date();
    demoUsersTemplate = demoUserSeeds.map((seed) => ({
      id: seed.id,
      phone: seed.phone ?? null,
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
  private readonly refreshTokens = new Map<string, StoredRefreshToken>();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.store.clear();
    this.refreshTokens.clear();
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

  async findByPhone(phone: string): Promise<StoredAuthUser | null> {
    for (const user of this.store.values()) {
      if (user.phone === phone) return user;
    }
    return null;
  }

  async findById(id: string): Promise<StoredAuthUser | null> {
    return this.store.get(id) ?? null;
  }

  async listByRole(role: UserRole): Promise<StoredAuthUser[]> {
    const result: StoredAuthUser[] = [];
    for (const user of this.store.values()) {
      const matches =
        role === 'executor'
          ? user.role === 'executor' || user.executorProfile !== null
          : role === 'customer'
            ? user.role === 'customer' || user.customerProfile !== null
            : user.role === role;
      if (matches) {
        result.push(structuredClone(user));
      }
    }
    return result;
  }

  async updateContacts(id: string, fullName: string, email: string) {
    const user = this.store.get(id);
    if (user) this.store.set(id, { ...user, fullName, email });
  }

  async patchCustomerAccount(id: string, patch: CustomerAccountPatch): Promise<StoredAuthUser> {
    const existing = this.store.get(id);
    if (!existing?.customerProfile) throw new Error('Customer not found');
    const updated = {
      ...existing,
      fullName: patch.fullName ?? existing.fullName,
      email: patch.email ?? existing.email,
      customerProfile: {
        ...existing.customerProfile,
        ...patch.fields,
        preferences: {
          ...DEFAULT_CUSTOMER_PREFERENCES,
          ...existing.customerProfile.preferences,
          ...patch.preferences,
        },
      },
    };
    this.store.set(id, updated);
    return structuredClone(updated);
  }

  async appendReadNotificationIds(id: string, ids: string[]): Promise<void> {
    const previous = this.store.get(id)?.customerProfile?.preferences?.readNotificationIds ?? [];
    const refreshed = new Set(ids);
    await this.patchCustomerAccount(id, {
      fields: {},
      preferences: {
        readNotificationIds: [...previous.filter((id) => !refreshed.has(id)), ...refreshed].slice(
          -10000,
        ),
      },
    });
  }

  async updateRolesAndProfiles(
    id: string,
    patch: UpdateAuthRolesAndProfilesPatch,
  ): Promise<StoredAuthUser> {
    const existing = this.store.get(id);
    if (!existing) {
      throw new Error('Auth user not found');
    }
    const updated: StoredAuthUser = {
      ...existing,
      ...(patch.role !== undefined ? { role: patch.role } : {}),

      ...(patch.customerProfile !== undefined
        ? { customerProfile: structuredClone(patch.customerProfile) }
        : {}),
      ...(patch.executorProfile !== undefined
        ? { executorProfile: structuredClone(patch.executorProfile) }
        : {}),
    };
    this.store.set(id, updated);
    return structuredClone(updated);
  }
  async create(input: CreateAuthUserInput): Promise<StoredAuthUser> {
    const user: StoredAuthUser = {
      id: randomUUID(),
      email: normalizeEmail(input.email),
      phone: input.phone ?? null,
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

  async createRefreshToken(input: CreateRefreshTokenInput): Promise<StoredRefreshToken> {
    const record: StoredRefreshToken = {
      id: input.id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      activeRole: input.activeRole,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedByTokenId: null,
      createdAt: new Date(),
    };
    this.refreshTokens.set(record.id, record);
    return structuredClone(record);
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null> {
    for (const record of this.refreshTokens.values()) {
      if (record.tokenHash === tokenHash) {
        return structuredClone(record);
      }
    }
    return null;
  }

  async rotateRefreshToken(input: RotateRefreshTokenInput): Promise<StoredRefreshToken> {
    const current = this.refreshTokens.get(input.currentTokenId);
    if (!current || current.revokedAt !== null) {
      throw new Error('Refresh token was already rotated or revoked');
    }

    const next: StoredRefreshToken = {
      id: input.next.id,
      userId: input.next.userId,
      tokenHash: input.next.tokenHash,
      activeRole: input.next.activeRole,
      expiresAt: input.next.expiresAt,
      revokedAt: null,
      replacedByTokenId: null,
      createdAt: new Date(),
    };

    this.refreshTokens.set(current.id, {
      ...current,
      revokedAt: new Date(),
      replacedByTokenId: next.id,
    });
    this.refreshTokens.set(next.id, next);

    return structuredClone(next);
  }

  async revokeRefreshTokenByHash(tokenHash: string): Promise<boolean> {
    for (const [id, record] of this.refreshTokens) {
      if (record.tokenHash === tokenHash) {
        if (record.revokedAt !== null) {
          return false;
        }
        this.refreshTokens.set(id, { ...record, revokedAt: new Date() });
        return true;
      }
    }
    return false;
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    for (const [id, record] of this.refreshTokens) {
      if (record.userId === userId && record.revokedAt === null) {
        this.refreshTokens.set(id, { ...record, revokedAt: new Date() });
      }
    }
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
  resetPhoneVerificationCodesForTests();
  resetPhoneOtp();
}
