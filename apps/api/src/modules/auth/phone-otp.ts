import { randomInt, randomUUID } from 'node:crypto';
import { config } from '@api/core/config';
import { AppError } from '@api/core/errors';
import { getRedis } from '@api/core/redis';
import type { SwitchableAccountRole } from '@app/shared';
import { isDemoPhoneForRole } from './auth.seed';

const RETRY_SECONDS = 30;
const TTL_MS = 180_000;
const REDIS_CHALLENGE_PREFIX = 'auth:otp:challenge:';
const REDIS_REGISTRATION_PREFIX = 'auth:otp:registration:';

interface Challenge {
  requestId: string;
  phone: string;
  role: SwitchableAccountRole;
  code: string;
  expiresAt: number;
  remaining: number;
  used: boolean;
}

const challenges = new Map<string, Challenge>();
const registrations = new Map<string, Challenge>();

function shouldExposeDevCode(): boolean {
  return config.NODE_ENV !== 'production' || config.OTP_DEV_FALLBACK;
}

async function readFromRedis<T>(redisKey: string): Promise<T | null> {
  if (!config.REDIS_URL) return null;
  try {
    const raw = await getRedis().get(redisKey);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function writeToRedis(redisKey: string, value: unknown, ttlMs: number): Promise<void> {
  if (!config.REDIS_URL || ttlMs <= 0) return;
  try {
    await getRedis().set(redisKey, JSON.stringify(value), 'PX', Math.max(1_000, ttlMs));
  } catch {
    // Fallback to in-memory Map when Redis is unavailable.
  }
}

async function deleteFromRedis(redisKey: string): Promise<void> {
  if (!config.REDIS_URL) return;
  try {
    await getRedis().del(redisKey);
  } catch {
    // Fallback to in-memory Map when Redis is unavailable.
  }
}

async function loadChallenge(key: string): Promise<Challenge | undefined> {
  const fromRedis = await readFromRedis<Challenge>(`${REDIS_CHALLENGE_PREFIX}${key}`);
  if (fromRedis) {
    challenges.set(key, fromRedis);
    return fromRedis;
  }
  return challenges.get(key);
}

async function saveChallenge(key: string, challenge: Challenge): Promise<void> {
  challenges.set(key, challenge);
  await writeToRedis(
    `${REDIS_CHALLENGE_PREFIX}${key}`,
    challenge,
    challenge.expiresAt - Date.now(),
  );
}

async function loadRegistration(token: string): Promise<Challenge | undefined> {
  const fromRedis = await readFromRedis<Challenge>(`${REDIS_REGISTRATION_PREFIX}${token}`);
  if (fromRedis) {
    registrations.set(token, fromRedis);
    return fromRedis;
  }
  return registrations.get(token);
}

export function resetPhoneOtp(): void {
  challenges.clear();
  registrations.clear();
}

export async function issuePhoneOtp(phone: string, role: SwitchableAccountRole) {
  const now = Date.now();
  for (const [key, challenge] of challenges) {
    if (challenge.expiresAt <= now) challenges.delete(key);
  }
  for (const [token, challenge] of registrations) {
    if (challenge.expiresAt <= now) registrations.delete(token);
  }
  const key = role + phone;
  const existing = await loadChallenge(key);
  if (
    existing &&
    !isDemoPhoneForRole(phone, role) &&
    existing.expiresAt - TTL_MS + RETRY_SECONDS * 1000 > now
  ) {
    throw new AppError('OTP_RETRY_COOLDOWN', 'Повторите запрос через 30 секунд', 429);
  }
  const requestId = randomUUID();
  const code = isDemoPhoneForRole(phone, role)
    ? '1234'
    : String(randomInt(0, 10000)).padStart(4, '0');
  const expiresAt = now + TTL_MS;
  await saveChallenge(key, {
    requestId,
    phone,
    role,
    code,
    expiresAt,
    remaining: 5,
    used: false,
  });
  return {
    requestId,
    phone,
    expiresAt: new Date(expiresAt).toISOString(),
    retryAfterSeconds: RETRY_SECONDS,
    ...(shouldExposeDevCode() ? { devCode: code } : {}),
  };
}

export async function consumePhoneOtp(phone: string, role: SwitchableAccountRole, code: string) {
  const key = role + phone;
  const challenge = await loadChallenge(key);
  if (!challenge || challenge.used || challenge.expiresAt <= Date.now() || !challenge.remaining) {
    throw invalidCode();
  }
  if (challenge.code !== code) {
    challenge.remaining -= 1;
    await saveChallenge(key, challenge);
    throw invalidCode();
  }
  challenge.used = true;
  await saveChallenge(key, challenge);
  return challenge;
}

function invalidCode() {
  return new AppError('INVALID_VERIFICATION_CODE', 'Код подтверждения неверен или истёк', 400);
}

export async function issuePhoneRegistration(challenge: Challenge): Promise<string> {
  const token = randomUUID();
  const entry: Challenge = { ...challenge, expiresAt: Date.now() + TTL_MS };
  registrations.set(token, entry);
  await writeToRedis(`${REDIS_REGISTRATION_PREFIX}${token}`, entry, TTL_MS);
  return token;
}

export async function getPhoneRegistration(token: string, role: SwitchableAccountRole) {
  const challenge = await loadRegistration(token);
  if (!challenge || challenge.role !== role || challenge.expiresAt <= Date.now()) {
    throw new AppError(
      'INVALID_VERIFICATION_TOKEN',
      'Подтверждение телефона отсутствует или истекло',
      400,
    );
  }
  return challenge.phone;
}

export async function consumePhoneRegistration(
  token: string,
  role: SwitchableAccountRole,
): Promise<string> {
  const phone = await getPhoneRegistration(token, role);
  registrations.delete(token);
  await deleteFromRedis(`${REDIS_REGISTRATION_PREFIX}${token}`);
  return phone;
}
