import { randomInt, randomUUID } from 'node:crypto';
import { AppError } from '@api/core/errors';
import type { SwitchableAccountRole } from '@app/shared';
import { isDemoPhoneForRole } from './auth.seed';

const RETRY_SECONDS = 30;
const TTL_MS = 180_000;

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

export function resetPhoneOtp(): void {
  challenges.clear();
  registrations.clear();
}

export function issuePhoneOtp(phone: string, role: SwitchableAccountRole) {
  const now = Date.now();
  for (const [key, challenge] of challenges) {
    if (challenge.expiresAt <= now) challenges.delete(key);
  }
  for (const [token, challenge] of registrations) {
    if (challenge.expiresAt <= now) registrations.delete(token);
  }
  const key = role + phone;
  const existing = challenges.get(key);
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
  challenges.set(key, { requestId, phone, role, code, expiresAt, remaining: 5, used: false });
  return {
    requestId,
    phone,
    expiresAt: new Date(expiresAt).toISOString(),
    retryAfterSeconds: RETRY_SECONDS,
    devCode: code,
  };
}

export function consumePhoneOtp(phone: string, role: SwitchableAccountRole, code: string) {
  const challenge = challenges.get(role + phone);
  if (!challenge || challenge.used || challenge.expiresAt <= Date.now() || !challenge.remaining) {
    throw invalidCode();
  }
  if (challenge.code !== code) {
    challenge.remaining -= 1;
    throw invalidCode();
  }
  challenge.used = true;
  return challenge;
}

function invalidCode() {
  return new AppError('INVALID_VERIFICATION_CODE', 'Код подтверждения неверен или истёк', 400);
}

export function issuePhoneRegistration(challenge: Challenge): string {
  const token = randomUUID();
  registrations.set(token, { ...challenge, expiresAt: Date.now() + TTL_MS });
  return token;
}

export function getPhoneRegistration(token: string, role: SwitchableAccountRole) {
  const challenge = registrations.get(token);
  if (!challenge || challenge.role !== role || challenge.expiresAt <= Date.now()) {
    throw new AppError(
      'INVALID_VERIFICATION_TOKEN',
      'Подтверждение телефона отсутствует или истекло',
      400,
    );
  }
  return challenge.phone;
}

export function consumePhoneRegistration(token: string, role: SwitchableAccountRole): string {
  const phone = getPhoneRegistration(token, role);
  registrations.delete(token);
  return phone;
}
