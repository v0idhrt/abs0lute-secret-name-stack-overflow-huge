import { randomInt } from 'node:crypto';
import { config } from '@api/core/config';
import { AppError } from '@api/core/errors';
import { getRedis } from '@api/core/redis';

export const PHONE_CODE_TTL_SECONDS = 600;
const REDIS_PHONE_CODE_PREFIX = 'auth:phone_code:';

interface PhoneCodeEntry {
  code: string;
  expiresAt: number;
  remaining: number;
}

const codes = new Map<string, PhoneCodeEntry>();

function shouldExposeDevCode(): boolean {
  return config.NODE_ENV !== 'production' || config.OTP_DEV_FALLBACK;
}

async function loadCode(key: string): Promise<PhoneCodeEntry | undefined> {
  if (config.REDIS_URL) {
    try {
      const raw = await getRedis().get(`${REDIS_PHONE_CODE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as PhoneCodeEntry;
        codes.set(key, parsed);
        return parsed;
      }
    } catch {
      // Fallback to in-memory Map when Redis is unavailable.
    }
  }
  return codes.get(key);
}

async function saveCode(key: string, entry: PhoneCodeEntry): Promise<void> {
  codes.delete(key);
  codes.set(key, entry);
  if (!config.REDIS_URL) return;
  const ttlMs = entry.expiresAt - Date.now();
  if (ttlMs <= 0) return;
  try {
    await getRedis().set(
      `${REDIS_PHONE_CODE_PREFIX}${key}`,
      JSON.stringify(entry),
      'PX',
      Math.max(1_000, ttlMs),
    );
  } catch {
    // Fallback to in-memory Map when Redis is unavailable.
  }
}

async function removeCode(key: string): Promise<void> {
  codes.delete(key);
  if (!config.REDIS_URL) return;
  try {
    await getRedis().del(`${REDIS_PHONE_CODE_PREFIX}${key}`);
  } catch {
    // Fallback to in-memory Map when Redis is unavailable.
  }
}

export function resetPhoneVerificationCodesForTests(): void {
  codes.clear();
}

export async function issuePhoneCode(phone: string): Promise<string | undefined> {
  const now = Date.now();
  // Expiry order follows insertion order, including reissued codes.
  for (const [key, entry] of codes) {
    if (entry.expiresAt > now) break;
    codes.delete(key);
  }
  const code = process.env.NODE_ENV === 'test' ? '123456' : String(randomInt(100000, 1000000));
  await saveCode(phone, { code, expiresAt: now + PHONE_CODE_TTL_SECONDS * 1000, remaining: 5 });
  return shouldExposeDevCode() ? code : undefined;
}

export async function consumePhoneCode(phone: string, code: string): Promise<void> {
  const entry = await loadCode(phone);
  if (!entry || entry.expiresAt <= Date.now() || entry.code !== code) {
    if (entry) {
      if (entry.expiresAt <= Date.now() || --entry.remaining <= 0) {
        await removeCode(phone);
      } else {
        await saveCode(phone, entry);
      }
    }
    throw new AppError('INVALID_VERIFICATION_CODE', 'Код подтверждения неверен или истёк', 400);
  }
  await removeCode(phone);
}
