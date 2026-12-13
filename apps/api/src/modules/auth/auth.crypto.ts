import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from '@api/core/config';
import { type UserRole, UserRoleSchema } from '@app/shared';
import { sign, verify } from 'hono/jwt';

const SCRYPT_PREFIX = 'scrypt';
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;
const JWT_ALGORITHM = 'HS256';
const REFRESH_TOKEN_BYTES = 32;

export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Opaque refresh tokens are random 256-bit values encoded as base64url, so they
 * can be sent through JSON without extra escaping. Only their SHA-256 hash is
 * ever persisted.
 */
export function generateRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

export function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export interface IssuedAccessToken {
  token: string;
  expiresAt: string;
}

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  exp: number;
}

/**
 * Vitest runs in the plain Node environment, so password hashing relies on
 * `node:crypto` rather than the Bun-only `Bun.password` API.
 * Format: `scrypt$<saltHex>$<hashHex>`.
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(SCRYPT_SALT_BYTES).toString('hex');
  const derivedKey = scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return `${SCRYPT_PREFIX}$${salt}$${derivedKey.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [algorithm, salt, hashHex] = storedHash.split('$');
  if (algorithm !== SCRYPT_PREFIX || !salt || !hashHex) {
    return false;
  }

  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length === 0) {
    return false;
  }

  const actual = scryptSync(password, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function issueAccessToken(user: {
  id: string;
  role: UserRole;
  email: string;
}): Promise<IssuedAccessToken> {
  const expiresAtEpochSeconds = Math.floor(Date.now() / 1000) + config.JWT_EXPIRES_IN_SECONDS;
  const token = await sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
      exp: expiresAtEpochSeconds,
    },
    config.JWT_SECRET,
    JWT_ALGORITHM,
  );

  return {
    token,
    expiresAt: new Date(expiresAtEpochSeconds * 1000).toISOString(),
  };
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const payload = await verify(token, config.JWT_SECRET, JWT_ALGORITHM);

  const parsedRole = UserRoleSchema.safeParse(payload.role);
  if (
    typeof payload.sub !== 'string' ||
    !parsedRole.success ||
    typeof payload.email !== 'string' ||
    typeof payload.exp !== 'number'
  ) {
    throw new Error('Invalid access token payload');
  }

  return {
    sub: payload.sub,
    role: parsedRole.data,
    email: payload.email,
    exp: payload.exp,
  };
}
