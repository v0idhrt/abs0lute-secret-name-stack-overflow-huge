import { randomInt } from 'node:crypto';
import { AppError } from '@api/core/errors';

export const PHONE_CODE_TTL_SECONDS = 600;
const codes = new Map<string, { code: string; expiresAt: number; remaining: number }>();

export function resetPhoneVerificationCodesForTests(): void {
  codes.clear();
}

export function issuePhoneCode(phone: string): string {
  const now = Date.now();
  // Expiry order follows insertion order, including reissued codes.
  for (const [key, entry] of codes) {
    if (entry.expiresAt > now) break;
    codes.delete(key);
  }
  const code = process.env.NODE_ENV === 'test' ? '123456' : String(randomInt(100000, 1000000));
  codes.delete(phone);
  codes.set(phone, { code, expiresAt: now + PHONE_CODE_TTL_SECONDS * 1000, remaining: 5 });
  return code;
}

export function consumePhoneCode(phone: string, code: string): void {
  const entry = codes.get(phone);
  if (!entry || entry.expiresAt <= Date.now() || entry.code !== code) {
    if (entry && (entry.expiresAt <= Date.now() || --entry.remaining === 0)) codes.delete(phone);
    throw new AppError('INVALID_VERIFICATION_CODE', 'Код подтверждения неверен или истёк', 400);
  }
  codes.delete(phone);
}
