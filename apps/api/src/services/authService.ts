import { randomUUID, timingSafeEqual } from 'node:crypto';

import type { PreferredLanguage, Role } from '@tayralsaad/types';
import { normalizePhone } from '@tayralsaad/utils';

import type { Logger } from 'pino';

import { env } from '../config/env.js';
import { UserModel } from '../models/User.js';
import { ensureDriverProfile } from './driverProfileService.js';
import { HttpError, NotFoundError, UnauthorizedError } from '../utils/httpError.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { hashRefreshJti, signAccessToken, signRefreshToken, type RefreshTokenPayload } from '../utils/signTokens.js';
import { verifyRefreshToken } from '../utils/verifyTokens.js';

type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

async function saveRefreshHashes(userId: string, hashedJti: string, familyId: string): Promise<void> {
  await UserModel.findByIdAndUpdate(userId, {
    $set: {
      'refreshSession.hashedJti': hashedJti,
      'refreshSession.familyId': familyId,
      'refreshSession.expiresAt': new Date(Date.now() + env.JWT_REFRESH_TTL_SECONDS * 1000),
    },
  }).exec();
}

type UserJwtSource = {
  id: string;
  role: string;
  preferredLanguage: string;
};

export async function issueAuthTokens(params: {
  user: UserJwtSource;
  familyId?: string;
}): Promise<AuthTokens> {
  const familyId = params.familyId ?? randomUUID();
  const refreshJti = randomUUID();

  await saveRefreshHashes(params.user.id, hashRefreshJti(refreshJti), familyId);

  const accessToken = signAccessToken({
    sub: params.user.id,
    role: params.user.role as Role,
    prefs: params.user.preferredLanguage as PreferredLanguage,
  });

  const refreshToken = signRefreshToken({
    sub: params.user.id,
    fam: familyId,
    jti: refreshJti,
  });

  return {
    accessToken,
    refreshToken,
    expiresIn: env.JWT_ACCESS_TTL_SECONDS,
  };
}

export async function rotateRefreshToken(refreshToken: string): Promise<AuthTokens> {
  let payload: RefreshTokenPayload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new UnauthorizedError('UNAUTHORIZED', 'رمز منتهي', 'Invalid refresh token.');
  }

  const userId = payload.sub;

  const user = await UserModel.findById(userId);
  if (!user?.refreshSession?.hashedJti || user.refreshSession.familyId !== payload.fam) {
    throw new UnauthorizedError('UNAUTHORIZED', 'جلسة غير صالحة', 'Session invalidated.');
  }

  const hashedIncoming = hashRefreshJti(payload.jti);
  if (hashedIncoming !== user.refreshSession.hashedJti) {
    await UserModel.findByIdAndUpdate(userId, {
      $unset: { refreshSession: 1 },
    }).exec();
    throw new UnauthorizedError(
      'UNAUTHORIZED',
      'إعادة استخدام الرمز',
      'Refresh token reuse detected.',
    );
  }

  const newJti = randomUUID();
  await saveRefreshHashes(user.id, hashRefreshJti(newJti), payload.fam);

  const accessToken = signAccessToken({
    sub: user.id,
    role: user.role as Role,
    prefs: user.preferredLanguage as PreferredLanguage,
  });

  const nextRefresh = signRefreshToken({
    sub: user.id,
    fam: payload.fam,
    jti: newJti,
  });

  return { accessToken, refreshToken: nextRefresh, expiresIn: env.JWT_ACCESS_TTL_SECONDS };
}

export async function revokeRefreshTokens(userId: string): Promise<void> {
  await UserModel.findByIdAndUpdate(userId, {
    $unset: { refreshSession: 1 },
  }).exec();
}

export async function signupOrUpsertVerifiedUser(params: {
  phone: string;
  name?: string;
  role?: 'sender' | 'driver';
  logger?: Logger;
}) {
  const normalizedName = params.name?.trim();

  let user = await UserModel.findOne({ phone: params.phone });
  if (!user) {
    // Role is only honored on first signup; existing accounts keep their role.
    user = await UserModel.create({
      phone: params.phone,
      name: normalizedName ?? 'مستخدم طير السعد',
      role: params.role ?? 'sender',
      preferredLanguage: 'ar',
      defaultAddresses: [],
    });
    if (user.role === 'driver') {
      await ensureDriverProfile(user.id);
    }
    return user;
  }
  if (normalizedName) user.name = normalizedName;
  await user.save();
  params.logger?.debug({ userId: user.id }, '[auth] Upsert verified user profile');
  return user;
}

/** Constant-time string compare that never throws on length mismatch. */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Single bootstrap admin login: validates email + password against env and
 * returns (upserting if needed) the one admin user document. No OTP involved.
 */
export async function adminEmailPasswordLogin(params: { email: string; password: string }) {
  const emailOk = safeEqual(params.email.trim().toLowerCase(), env.ADMIN_EMAIL.trim().toLowerCase());
  const passOk = safeEqual(params.password, env.ADMIN_PASSWORD);
  if (!emailOk || !passOk) {
    throw new UnauthorizedError('UNAUTHORIZED', 'بيانات الدخول غير صحيحة', 'Invalid admin credentials.');
  }

  const user = await UserModel.findOneAndUpdate(
    { phone: env.ADMIN_PHONE },
    {
      $set: { role: 'admin', name: 'مسؤول النظام' },
      $setOnInsert: { phone: env.ADMIN_PHONE, preferredLanguage: 'ar' },
    },
    { new: true, upsert: true },
  );
  return user;
}

/**
 * Registers a new sender/driver with a normalized Iraqi phone (+964...) and
 * scrypt-hashed password. Prevents duplicate accounts across 077... / +96477... formats.
 */
export async function registerWithPassword(params: {
  name: string;
  phone: string;
  password: string;
  role: 'sender' | 'driver';
}) {
  const normalized = normalizePhone(params.phone);
  const existing = await UserModel.findOne({ phone: normalized }).select('+passwordHash');
  if (existing) {
    if (existing.passwordHash || existing.role === 'admin') {
      throw new HttpError(
        409,
        'PHONE_ALREADY_REGISTERED',
        'رقم الهاتف مسجل مسبقاً، يرجى تسجيل الدخول',
        'This phone number is already registered. Please sign in.',
      );
    }
    // Legacy account created via OTP/seed without a password yet: allow setting password once.
    existing.passwordHash = await hashPassword(params.password);
    if (params.name.trim()) existing.name = params.name.trim();
    await existing.save();
    if (existing.role === 'driver') {
      await ensureDriverProfile(existing.id);
    }
    return existing;
  }
  const passwordHash = await hashPassword(params.password);
  const user = await UserModel.create({
    phone: normalized,
    name: params.name.trim(),
    passwordHash,
    role: params.role,
    preferredLanguage: 'ar',
    defaultAddresses: [],
  });
  if (user.role === 'driver') {
    await ensureDriverProfile(user.id);
  }
  return user;
}

/**
 * Authenticates an existing sender/driver by normalized phone + scrypt password.
 */
export async function loginWithPassword(params: { phone: string; password: string }) {
  const normalized = normalizePhone(params.phone);
  const user = await UserModel.findOne({ phone: normalized }).select('+passwordHash');
  if (!user || !user.passwordHash) {
    throw new UnauthorizedError(
      'UNAUTHORIZED',
      'رقم الهاتف أو كلمة المرور غير صحيحة',
      'Invalid phone number or password.',
    );
  }
  const valid = await verifyPassword(params.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError(
      'UNAUTHORIZED',
      'رقم الهاتف أو كلمة المرور غير صحيحة',
      'Invalid phone number or password.',
    );
  }
  return user;
}

/**
 * Allows an authenticated admin to reset any user's password and revoke
 * existing refresh sessions (for forgot-password support before OTP recovery).
 */
export async function adminResetUserPassword(params: { userId: string; newPassword: string }) {
  const passwordHash = await hashPassword(params.newPassword);
  const user = await UserModel.findByIdAndUpdate(
    params.userId,
    {
      $set: { passwordHash },
      $unset: { refreshSession: 1 },
    },
    { new: true },
  );
  if (!user) {
    throw new NotFoundError('USER_NOT_FOUND', 'المستخدم غير موجود', 'User not found.');
  }
  return user;
}
