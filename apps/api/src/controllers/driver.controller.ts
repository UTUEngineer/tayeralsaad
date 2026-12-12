import type { Request, Response } from 'express';
import mongoose from 'mongoose';

import { DriverModel } from '../models/Driver.js';
import { UserModel } from '../models/User.js';
import { PayoutBatchModel } from '../models/PayoutBatch.js';
import { ShipmentModel } from '../models/Shipment.js';
import { issueAuthTokens } from '../services/authService.js';
import { ensureDriverProfile, syncMissingDriverProfiles } from '../services/driverProfileService.js';
import { enrichShipmentDoc, enrichShipmentDocs } from '../services/shipmentPresenter.js';

import { broadcastDriverShipmentLocations } from '../sockets/io.js';

import { asyncHandler } from '../utils/asyncHandler.js';
import { sendOk } from '../utils/apiResponse.js';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/httpError.js';

async function propagateDriverPing(driverMongoIdStr: string, lat: number, lng: number) {
  const driverOid = new mongoose.Types.ObjectId(driverMongoIdStr);
  const active = await ShipmentModel.find({
    driverId: driverOid,
    status: { $in: ['assigned', 'arrived_pickup', 'picked_up', 'in_transit', 'arrived_dropoff'] },
  })
    .select({ _id: 1 })
    .lean();

  broadcastDriverShipmentLocations(
    driverMongoIdStr,
    active.map((s) => s._id!.toString()),
    lat,
    lng,
  );
}

export const applyDriver = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw new ForbiddenError();
  const existing = await DriverModel.findOne({ userId: req.auth.userId });
  let driver;
  if (existing) {
    existing.set({
      vehicle: req.body.vehicle,
      documents: req.body.documents,
      status: 'pending_review',
    });
    await existing.save();
    driver = existing;
  } else {
    driver = await DriverModel.create({
      userId: req.auth.userId,
      vehicle: req.body.vehicle,
      documents: req.body.documents,
      status: 'pending_review',
      serviceCities: ['baghdad'],
      earnings: {},
    });

    await UserModel.findByIdAndUpdate(req.auth.userId, { role: 'driver' }).exec();
  }

  const user = await UserModel.findById(req.auth.userId);
  if (!user) throw new NotFoundError();

  const payload: Record<string, unknown> = { driver };
  const jwtRole = String(req.auth.role ?? '').toLowerCase();
  const dbRole = String(user.role ?? '').toLowerCase();

  if (jwtRole !== dbRole) {
    const tokens = await issueAuthTokens({
      user: {
        id: user.id ?? user._id.toString(),
        role: user.role,
        preferredLanguage: user.preferredLanguage,
      },
    });
    payload.user = user;
    payload.accessToken = tokens.accessToken;
    payload.refreshToken = tokens.refreshToken;
    payload.expiresIn = tokens.expiresIn;
  }

  sendOk(res, payload);
});

/**
 * Public (authenticated) directory of approved active drivers that senders/merchants
 * can browse and select when creating a new shipment.
 * Optional `?city=<cityKey>` filters drivers serving that city.
 */
export const listAvailableDrivers = asyncHandler(async (req: Request, res: Response) => {
  await syncMissingDriverProfiles();
  const city = typeof req.query.city === 'string' && req.query.city.trim() ? req.query.city.trim().toLowerCase() : undefined;
  const filter: Record<string, unknown> = { status: 'active' };
  if (city) {
    filter.serviceCities = city;
  }

  const drivers = await DriverModel.find(filter).limit(100).lean();
  const driverIds = drivers.map((d) => d._id);
  const userIds = drivers.map((d) => d.userId).filter(Boolean);
  const [users, deliveredAgg] = await Promise.all([
    UserModel.find({ _id: { $in: userIds } })
      .select({ name: 1, phone: 1, avatarUrl: 1, rating: 1 })
      .lean(),
    ShipmentModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { status: 'delivered', driverId: { $in: driverIds } } },
      { $group: { _id: '$driverId', count: { $sum: 1 } } },
    ]),
  ]);
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));
  const completedMap = new Map(deliveredAgg.map((row) => [row._id.toString(), row.count]));

  const items = drivers
    .map((d) => {
      const user = userMap.get(d.userId.toString());
      return {
        id: d._id.toString(),
        name: user?.name ?? 'سائق طير السعد',
        phone: user?.phone ?? '',
        avatarUrl: user?.avatarUrl ?? null,
        isOnline: Boolean(d.isOnline),
        serviceCities: d.serviceCities ?? [],
        vehicle: d.vehicle ?? { type: 'car', plate: '', model: '', color: '' },
        rating: user?.rating ?? { average: 0, count: 0 },
        completedCount: completedMap.get(d._id.toString()) ?? 0,
      };
    })
    .sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      if ((b.rating.average ?? 0) !== (a.rating.average ?? 0)) {
        return (b.rating.average ?? 0) - (a.rating.average ?? 0);
      }
      return b.completedCount - a.completedCount;
    });

  sendOk(res, { items, total: items.length });
});

export const getDriverProfile = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError();
  const [user, completedCount, activeCount] = await Promise.all([
    UserModel.findById(driver.userId).select({ name: 1, phone: 1, avatarUrl: 1, rating: 1 }).lean(),
    ShipmentModel.countDocuments({ driverId: driver._id, status: 'delivered' }),
    ShipmentModel.countDocuments({
      driverId: driver._id,
      status: { $in: ['assigned', 'arrived_pickup', 'picked_up', 'in_transit', 'arrived_dropoff'] },
    }),
  ]);
  sendOk(res, {
    ...driver.toObject(),
    user: user
      ? {
          id: user._id.toString(),
          name: user.name,
          phone: user.phone,
          avatarUrl: user.avatarUrl ?? null,
          rating: user.rating ?? { average: 0, count: 0 },
        }
      : null,
    stats: {
      completedCount,
      activeCount,
    },
  });
});

/**
 * Private shipments list for THIS authenticated driver ONLY (never returns another driver's orders).
 */
export const getDriverShipments = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError('DRIVER_PROFILE_REQUIRED', 'تسجيل السائق غير موجود', 'Driver profile missing.');

  const items = await ShipmentModel.find({ driverId: driver._id })
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();

  sendOk(res, await enrichShipmentDocs(items, { stripOtps: 'all' }));
});

export const updateDriverDocuments = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError('DRIVER_PROFILE_REQUIRED', 'تسجيل السائق غير موجود', 'Driver profile missing.');

  for (const key of ['licenseUrl', 'vehicleRegUrl', 'driverIdUrl'] as const) {
    if (req.body[key]) driver.set(`documents.${key}`, req.body[key]);
  }
  // New documents must be re-verified by an admin.
  driver.set('documents.verifiedAt', undefined);
  driver.set('documents.verifiedBy', undefined);
  if (driver.status === 'active') driver.status = 'pending_review';
  await driver.save();
  sendOk(res, driver);
});

export const getActiveShipment = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError('DRIVER_PROFILE_REQUIRED', 'تسجيل السائق غير موجود', 'Driver profile missing.');

  const shipment = await ShipmentModel.findOne({
    driverId: driver._id,
    status: { $in: ['assigned', 'arrived_pickup', 'picked_up', 'in_transit', 'arrived_dropoff'] },
  }).sort({ updatedAt: -1 });

  sendOk(res, shipment ? await enrichShipmentDoc(shipment, { stripOtps: 'all' }) : null);
});

export const toggleOnline = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError();
  driver.isOnline = req.body.isOnline;
  await driver.save();
  sendOk(res, driver);
});

export const postDriverLocation = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError();

  driver.currentLocation = {
    lat: req.body.lat,
    lng: req.body.lng,
    updatedAt: new Date(),
  };
  await driver.save();

  await propagateDriverPing(driver.id, req.body.lat, req.body.lng);

  return res.sendStatus(204);
});

export const getDriverEarnings = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError();

  const available = driver.earnings?.available ?? 0;
  const pendingPayout = driver.earnings?.pendingPayout ?? 0;
  const totalEarned = driver.earnings?.totalEarned ?? 0;

  const recent = await ShipmentModel.find({
    driverId: driver._id,
    status: { $in: ['delivered', 'cancelled', 'disputed'] },
  })
    .sort({ updatedAt: -1 })
    .limit(5)
    .select({ trackingCode: 1, status: 1, pricing: 1 })
    .lean();

  sendOk(res, {
    available,
    pendingPayout,
    totalEarned,
    recent,
  });
});

export const requestPayoutBatch = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError();
  const balance = driver.earnings?.available ?? 0;
  if (balance <= 0) {
    throw new ValidationError('لا يوجد رصيد', 'No payout balance.');
  }

  const amount = balance;

  driver.set('earnings.pendingPayout', (driver.earnings?.pendingPayout ?? 0) + amount);
  driver.set('earnings.available', 0);
  await driver.save();

  const batch = await PayoutBatchModel.create({
    driverId: driver._id,
    shipmentIds: [],
    amount,
    method: 'zaincash',
    status: 'pending',
  });

  req.logger.info({ payoutId: batch.id }, '[payout] batch created');
  sendOk(res, batch, 201);
});
