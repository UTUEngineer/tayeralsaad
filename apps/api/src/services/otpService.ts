import type { Logger } from 'pino';

import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';
import { HttpError } from '../utils/httpError.js';
import { otpGenerator } from '../utils/otpGenerator.js';
import { isWhatsAppConfigured, sendWhatsAppOtp } from './whatsappCloud.js';

type PendingOtp = { code: string; expiresAt: number; attempts: number };
type OtpIssueResult = { expiresIn: number; devCode?: string };

/** Max wrong guesses before a code is burned (brute-force protection). */
const MAX_VERIFY_ATTEMPTS = 5;
const REDIS_OTP_PREFIX = 'otp:login:';

/**
 * In-memory fallback OTP store when Redis is not configured/connected.
 * For horizontal scaling across multiple API instances, set REDIS_URL.
 */
const pending = new Map<string, PendingOtp>();

async function savePendingOtp(phone: string, entry: PendingOtp, ttlMs: number): Promise<void> {
  const redis = getRedis();
  if (redis && redis.status === 'ready') {
    await redis.set(`${REDIS_OTP_PREFIX}${phone}`, JSON.stringify(entry), 'PX', Math.max(1000, ttlMs));
    return;
  }
  pending.set(phone, entry);
}

async function getPendingOtp(phone: string): Promise<PendingOtp | null> {
  const redis = getRedis();
  if (redis && redis.status === 'ready') {
    const raw = await redis.get(`${REDIS_OTP_PREFIX}${phone}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PendingOtp;
    } catch {
      return null;
    }
  }
  return pending.get(phone) ?? null;
}

async function deletePendingOtp(phone: string): Promise<void> {
  const redis = getRedis();
  if (redis && redis.status === 'ready') {
    await redis.del(`${REDIS_OTP_PREFIX}${phone}`);
  }
  pending.delete(phone);
}

export async function requestOtp(phone: string, logger?: Logger): Promise<OtpIssueResult> {
  const isProd = env.NODE_ENV === 'production';
  const whatsappReady = isWhatsAppConfigured(env);

  if (isProd && !whatsappReady) {
    logger?.error({ phone }, '[otp] WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID missing in production');
    throw new HttpError(
      503,
      'OTP_PROVIDER_UNCONFIGURED',
      'خدمة إرسال رمز التحقق غير مفعلة حالياً',
      'Verification code delivery is not configured.',
    );
  }

  const code = otpGenerator();
  const ttlMs = isProd ? 60_000 : 5 * 60_000;
  await savePendingOtp(phone, { code, expiresAt: Date.now() + ttlMs, attempts: 0 }, ttlMs);

  if (whatsappReady) {
    const sent = await sendWhatsAppOtp(env, phone, code);
    if (!sent) {
      if (isProd) {
        await deletePendingOtp(phone);
        throw new HttpError(
          502,
          'OTP_DELIVERY_FAILED',
          'تعذر إرسال رمز التحقق عبر واتساب، يرجى المحاولة لاحقاً',
          'Failed to deliver verification code via WhatsApp.',
        );
      }
      logger?.warn({ phone }, '[otp][dev] WhatsApp delivery failed; devCode still returned');
    } else {
      logger?.info({ phone }, '[otp] sent via WhatsApp');
    }
  } else {
    logger?.info({ phone, code }, '[otp][dev] stub (WhatsApp not configured)');
  }

  const expiresIn = Math.floor(ttlMs / 1000);
  if (!isProd) {
    return { expiresIn, devCode: code };
  }
  return { expiresIn };
}

export async function consumeOtp(phone: string, code: string): Promise<boolean> {
  const entry = await getPendingOtp(phone);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    await deletePendingOtp(phone);
    return false;
  }
  if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
    await deletePendingOtp(phone);
    return false;
  }
  if (entry.code !== code) {
    entry.attempts += 1;
    if (entry.attempts >= MAX_VERIFY_ATTEMPTS) {
      await deletePendingOtp(phone);
    } else {
      await savePendingOtp(phone, entry, entry.expiresAt - Date.now());
    }
    return false;
  }
  await deletePendingOtp(phone);
  return true;
}
