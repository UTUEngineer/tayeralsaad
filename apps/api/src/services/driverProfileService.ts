import mongoose from 'mongoose';

import { DriverModel } from '../models/Driver.js';
import { UserModel } from '../models/User.js';

export const DEFAULT_DRIVER_SERVICE_CITIES = [
  'baghdad',
  'basra',
  'erbil',
  'mosul',
  'najaf',
  'karbala',
  'sulaymaniyah',
  'kirkuk',
];

/**
 * Ensures a `DriverModel` profile exists for a user with role `driver` (or `admin` testing driver view).
 * Prevents "Driver profile missing" errors for newly registered drivers and enables immediate dispatch.
 */
export async function ensureDriverProfile(userId?: string) {
  if (!userId || !mongoose.isValidObjectId(userId)) return null;

  const existing = await DriverModel.findOne({ userId });
  if (existing) return existing;

  const user = await UserModel.findById(userId).select({ role: 1 }).lean();
  if (!user || (user.role !== 'driver' && user.role !== 'admin')) {
    return null;
  }

  return DriverModel.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId) },
    {
      $setOnInsert: {
        userId: new mongoose.Types.ObjectId(userId),
        status: 'active',
        isOnline: true,
        serviceCities: DEFAULT_DRIVER_SERVICE_CITIES,
        vehicle: { type: 'car', plate: '', model: '', color: '' },
        documents: { licenseUrl: '', vehicleRegUrl: '' },
        earnings: { available: 0, pendingPayout: 0, totalEarned: 0 },
      },
    },
    { upsert: true, new: true },
  );
}

/**
 * Backfills `DriverModel` documents for any `UserModel` with `role: 'driver'` that
 * registered before auto-provisioning was enabled.
 */
export async function syncMissingDriverProfiles(): Promise<void> {
  const driverUsers = await UserModel.find({ role: 'driver' }).select({ _id: 1 }).lean();
  if (driverUsers.length === 0) return;

  const userIds = driverUsers.map((u) => u._id);
  const existing = await DriverModel.find({ userId: { $in: userIds } })
    .select({ userId: 1 })
    .lean();
  const existingSet = new Set(existing.map((d) => d.userId.toString()));

  const missing = userIds.filter((id) => !existingSet.has(id.toString()));
  if (missing.length === 0) return;

  await Promise.all(
    missing.map((uid) =>
      DriverModel.findOneAndUpdate(
        { userId: uid },
        {
          $setOnInsert: {
            userId: uid,
            status: 'active',
            isOnline: true,
            serviceCities: DEFAULT_DRIVER_SERVICE_CITIES,
            vehicle: { type: 'car', plate: '', model: '', color: '' },
            documents: { licenseUrl: '', vehicleRegUrl: '' },
            earnings: { available: 0, pendingPayout: 0, totalEarned: 0 },
          },
        },
        { upsert: true, new: true },
      ).catch(() => undefined),
    ),
  );
}
