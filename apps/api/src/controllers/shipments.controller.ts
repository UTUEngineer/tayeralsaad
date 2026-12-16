import { generateTrackingCode, normalizePhone } from '@tayralsaad/utils';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';

import { DriverModel } from '../models/Driver.js';
import { UserModel } from '../models/User.js';
import { notificationQueue } from '../queues/index.js';
import { ShipmentModel } from '../models/Shipment.js';
import {
  isAssignableDriver,
  notifyAssignedDriver,
  pickDriverForShipment,
} from '../services/dispatchService.js';
import { ensureDriverProfile } from '../services/driverProfileService.js';
import { haversineKm } from '../services/geo.js';
import { enrichShipmentDoc, enrichShipmentDocs, sanitizeShipmentForDriver } from '../services/shipmentPresenter.js';
import { quoteShipment } from '../services/pricingService.js';
import {
  emitDriverAssigned,
  emitShipmentEta,
  emitShipmentStatus,
} from '../sockets/emitShipment.js';
import { sendOk } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { otpGenerator } from '../utils/otpGenerator.js';
import {
  ConflictError,
  ForbiddenError,
  HttpError,
  NotFoundError,
  ValidationError,
} from '../utils/httpError.js';

function scrubCity<T extends { city: string }>(addr: T): T {
  return { ...addr, city: addr.city.trim().toLowerCase() };
}

function pushedHistory(status: string, userId?: string) {
  const entry: Record<string, unknown> = { status, at: new Date() };
  if (userId) entry.by = new mongoose.Types.ObjectId(userId);
  return entry as {
    status: string;
    at: Date;
    by?: mongoose.Types.ObjectId;
  };
}

async function shipmentForRoles(
  shipmentId: string,
  rule: 'sender' | 'driver' | 'either' | 'sender_or_admin',
  userId?: string,
) {
  const shipment = await ShipmentModel.findById(shipmentId);
  if (!shipment) throw new NotFoundError();

  const user = await UserModel.findById(userId).select({ role: 1, phone: 1 }).lean();
  const isAdmin = user?.role === 'admin';

  const isSender = shipment.senderId.toString() === userId;
  const driverProfile = await DriverModel.findOne({ userId }).select({ _id: 1 }).lean();
  const isDriverAssigned =
    !!driverProfile?._id && !!shipment.driverId && shipment.driverId.equals(driverProfile._id);

  const isReceiver =
    !!user?.phone &&
    normalizePhone(String(shipment.receiver.phone)) === normalizePhone(String(user.phone));

  if (rule === 'either' && (isSender || isDriverAssigned || isAdmin || isReceiver)) return shipment;
  if (rule === 'sender_or_admin' && (isSender || isAdmin)) return shipment;
  if (rule === 'sender' && (isSender || isAdmin)) return shipment;
  if (rule === 'driver' && (isDriverAssigned || isAdmin)) return shipment;

  throw new ForbiddenError();
}

export const shipmentsQuoteController = asyncHandler(async (req: Request, res: Response) => {
  const pickup = scrubCity(req.body.pickup);
  const dropoff = scrubCity(req.body.dropoff);

  const quote = await quoteShipment({
    pickupCity: pickup.city,
    pickup: pickup.location,
    dropoff: dropoff.location,
    packageType: req.body.package.type,
    service: req.body.service,
    customPrice: req.body.customPrice ?? req.body.package?.declaredValue,
  });

  sendOk(res, quote);
});

export const shipmentsCreateController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw new ForbiddenError();
  const pickup = scrubCity(req.body.pickup);
  const dropoff = scrubCity(req.body.dropoff);

  const quote = await quoteShipment({
    pickupCity: pickup.city,
    pickup: pickup.location,
    dropoff: dropoff.location,
    packageType: req.body.package.type,
    service: req.body.service,
    customPrice: req.body.customPrice ?? req.body.package?.declaredValue,
  });

  let trackingCode = generateTrackingCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const exists = await ShipmentModel.exists({ trackingCode });
    if (!exists) break;
    trackingCode = generateTrackingCode();
  }

  // If the sender chose a specific driver, lock the shipment exclusively to that driver.
  // Otherwise leave `driverId` unassigned so it appears as an open order for nearby online drivers
  // until one driver accepts it (strictly preventing silent lock to an offline/other driver).
  let linkedDriverId: string | null = null;
  if (req.body.driverId) {
    if (!(await isAssignableDriver(req.body.driverId))) {
      throw new ValidationError('السائق غير متاح', 'Selected driver is not available.');
    }
    linkedDriverId = req.body.driverId;
  }

  const labelCode =
    typeof req.body.labelCode === 'string' && req.body.labelCode.trim()
      ? req.body.labelCode.trim().toUpperCase()
      : undefined;
  if (labelCode) {
    const taken = await ShipmentModel.exists({ labelCode });
    if (taken) {
      throw new ConflictError('LABEL_TAKEN', 'الملصق مربوط بطلب آخر مسبقاً', 'Label already linked to another shipment.');
    }
  }

  const pickupOtp = otpGenerator();
  const deliveryOtp = otpGenerator();
  const receiverPhone = normalizePhone(req.body.receiver.phone);

  const shipment = await ShipmentModel.create({
    trackingCode,
    ...(labelCode ? { labelCode } : {}),
    senderId: new mongoose.Types.ObjectId(req.auth.userId),
    pickup,
    dropoff,
    receiver: { name: req.body.receiver.name, phone: receiverPhone },
    package: {
      ...req.body.package,
    },
    service: req.body.service,
    scheduledFor: req.body.scheduledFor,
    pricing: quote.pricing,
    payment: {
      method: req.body.paymentMethod,
      status: 'pending',
    },
    status: 'pending',
    driverId: linkedDriverId ? new mongoose.Types.ObjectId(linkedDriverId) : undefined,
    statusHistory: [
      {
        status: 'pending',
        at: new Date(),
        by: new mongoose.Types.ObjectId(req.auth.userId),
      },
    ],
    pickupOtp,
    deliveryOtp,
    proofs: {},
    etaMinutes: quote.etaMinutes,
  });

  await notificationQueue
    ?.add('created', {
      shipmentId: shipment.id,
      trackingCode: shipment.trackingCode,
      receiverPhone: shipment.receiver?.phone as string | undefined,
    })
    .catch(() => undefined);

  void notifyAssignedDriver(shipment.id);

  emitShipmentStatus(shipment.id, 'pending');

  sendOk(res, await enrichShipmentDoc(shipment), 201);
});

export const shipmentsMineController = asyncHandler(async (req: Request, res: Response) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  const skip = (page - 1) * limit;
  const filter: Record<string, unknown> = { senderId: new mongoose.Types.ObjectId(req.auth?.userId) };
  if (typeof req.query.status === 'string' && req.query.status.trim()) {
    filter.status = req.query.status;
  }

  const [items, total] = await Promise.all([
    ShipmentModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ShipmentModel.countDocuments(filter),
  ]);

  sendOk(res, { items: await enrichShipmentDocs(items), total });
});

/** Shipments where the authenticated user's phone matches `receiver.phone`. */
export const shipmentsIncomingController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth?.userId) throw new ForbiddenError();
  const me = await UserModel.findById(req.auth.userId).select({ phone: 1 }).lean();
  if (!me?.phone) throw new ForbiddenError();

  const phone = normalizePhone(String(me.phone));
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  const skip = (page - 1) * limit;
  const filter: Record<string, unknown> = { 'receiver.phone': phone };
  if (typeof req.query.status === 'string' && req.query.status.trim()) {
    filter.status = req.query.status;
  }

  const [items, total] = await Promise.all([
    ShipmentModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
    ShipmentModel.countDocuments(filter),
  ]);

  sendOk(res, { items: await enrichShipmentDocs(items, { stripOtps: 'pickup_only' }), total });
});

export const shipmentsGetController = asyncHandler(async (req: Request, res: Response) => {
  await shipmentForRoles(req.params.id, 'either', req.auth?.userId);
  const doc = await ShipmentModel.findById(req.params.id);
  if (!doc) throw new NotFoundError();

  const user = await UserModel.findById(req.auth?.userId).select({ role: 1, phone: 1 }).lean();
  const isAdmin = user?.role === 'admin';
  const isSender = doc.senderId.toString() === req.auth?.userId;
  const isReceiver =
    !!user?.phone &&
    normalizePhone(String(doc.receiver.phone)) === normalizePhone(String(user.phone));

  // Only sender and admin see both OTPs; receiver sees deliveryOtp only; driver NEVER sees any OTP.
  const stripOtps = isAdmin || isSender ? undefined : isReceiver ? 'pickup_only' : 'all';
  sendOk(res, await enrichShipmentDoc(doc, stripOtps ? { stripOtps } : undefined));
});

export const shipmentsCancelController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'sender', req.auth?.userId);
  if (!['pending', 'assigned'].includes(shipment.status)) {
    throw new ConflictError('SHIPMENT_LOCKED', 'لا يمكن الإلغاء الآن', 'Cannot cancel shipment in this status.');
  }
  shipment.status = 'cancelled';
  shipment.cancelledReason = req.body.reason;
  shipment.cancelledAt = new Date();
  shipment.statusHistory.push({ status: 'cancelled', at: new Date() });
  await shipment.save();
  emitShipmentStatus(shipment.id, shipment.status);
  sendOk(res, shipment);
});

export const shipmentsRateController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'sender_or_admin', req.auth?.userId);
  if (shipment.status !== 'delivered') {
    throw new ValidationError('غير مصرح بالتقييم حالياً', 'Rating not allowed.');
  }
  if (shipment.rating) {
    throw new ConflictError('SHIPMENT_ALREADY_RATED', 'تم التقييم مسبقاً', 'Shipment already rated.');
  }

  shipment.rating = {
    stars: req.body.stars,
    comment: req.body.comment,
    at: new Date(),
  };
  await shipment.save();

  if (shipment.driverId) {
    const driverDoc = await DriverModel.findById(shipment.driverId);
    const targetUserId = driverDoc?.userId?.toString();
    if (targetUserId) {
      const reviewed = await UserModel.findById(targetUserId);
      if (reviewed) {
        const prevAvg = reviewed.rating?.average ?? 0;
        const prevCount = reviewed.rating?.count ?? 0;
        const nextAvg =
          prevCount === 0 ? req.body.stars : (prevAvg * prevCount + req.body.stars) / (prevCount + 1);
        reviewed.rating = {
          average: Number(nextAvg.toFixed(2)),
          count: prevCount + 1,
        };
        await reviewed.save();
      }
    }
  }

  sendOk(res, shipment);
});

/**
 * Offers for the authenticated driver:
 * - Pending shipments explicitly assigned to THIS driver (private — never shown to other drivers)
 * - Pending unassigned shipments (`driverId` null/missing) so any available driver can accept them
 * Sorted: direct orders for this driver first, then unassigned orders nearest to driver's GPS location.
 */
export const shipmentsFeedController = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError('DRIVER_PROFILE_REQUIRED', 'تسجيل السائق غير موجود', 'Driver profile missing.');

  const feedFilter =
    req.auth?.role === 'admin'
      ? { status: 'pending' }
      : {
          status: 'pending',
          $or: [
            { driverId: driver._id },
            { driverId: { $exists: false } },
            { driverId: null },
          ],
        };

  const offers = await ShipmentModel.find(feedFilter)
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  const driverLoc =
    driver.currentLocation?.lat != null && driver.currentLocation?.lng != null
      ? { lat: driver.currentLocation.lat, lng: driver.currentLocation.lng }
      : null;

  const sorted = [...offers].sort((a, b) => {
    const aDirect = a.driverId && String(a.driverId) === driver._id.toString() ? 0 : 1;
    const bDirect = b.driverId && String(b.driverId) === driver._id.toString() ? 0 : 1;
    if (aDirect !== bDirect) return aDirect - bDirect;

    if (driverLoc) {
      const aLoc = a.pickup?.location;
      const bLoc = b.pickup?.location;
      const aDist = aLoc?.lat != null && aLoc?.lng != null ? haversineKm(driverLoc, aLoc) : Infinity;
      const bDist = bLoc?.lat != null && bLoc?.lng != null ? haversineKm(driverLoc, bLoc) : Infinity;
      if (aDist !== bDist) return aDist - bDist;
    }

    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  sendOk(res, await enrichShipmentDocs(sorted, { stripOtps: 'all' }));
});

export const shipmentsAcceptController = asyncHandler(async (req: Request, res: Response) => {
  const driver = await ensureDriverProfile(req.auth?.userId);
  if (!driver) throw new NotFoundError();

  const shipId = new mongoose.Types.ObjectId(req.params.id);
  const hist = pushedHistory('assigned', req.auth?.userId);
  const acceptFilter =
    req.auth?.role === 'admin'
      ? { _id: shipId, status: 'pending' }
      : {
          _id: shipId,
          status: 'pending',
          $or: [
            { driverId: driver._id },
            { driverId: { $exists: false } },
            { driverId: null },
          ],
        };
  const update = await ShipmentModel.updateOne(
    acceptFilter,
    {
      $set: {
        status: 'assigned',
        driverId: driver._id,
      },
      $push: {
        statusHistory: hist,
      },
    },
  );

  if (update.modifiedCount === 0) {
    throw new NotFoundError('SHIPMENT_UNAVAILABLE', 'لم يعد متاحًا', 'Shipment is no longer available.');
  }

  const shipment = await ShipmentModel.findById(req.params.id);
  if (!shipment) throw new NotFoundError();

  const driverCardUser = await UserModel.findById(driver.userId).lean();

  emitShipmentStatus(shipment.id, shipment.status);
  emitShipmentEta(shipment.id, shipment.etaMinutes ?? 30);

  emitDriverAssigned(shipment.id, {
    firstName: driverCardUser?.name?.split(/\s+/)[0] ?? 'سائق',
    photoUrl: driverCardUser?.avatarUrl ?? null,
    rating: driverCardUser?.rating ?? { average: 0, count: 0 },
    vehicle: driver.vehicle,
  });

  await notificationQueue
    ?.add('assigned', {
      shipmentId: shipment.id,
      trackingCode: shipment.trackingCode,
      receiverPhone: shipment.receiver?.phone as string | undefined,
    })
    .catch(() => undefined);

  sendOk(res, sanitizeShipmentForDriver(shipment));
});

export const shipmentsArrivedPickupController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'driver', req.auth?.userId);
  if (shipment.status !== 'assigned') throw new ConflictError('INVALID_STATE', 'حالة غير صالحة', 'Invalid state.');
  shipment.status = 'arrived_pickup';
  shipment.statusHistory.push(pushedHistory('arrived_pickup'));
  await shipment.save();
  emitShipmentStatus(shipment.id, shipment.status);
  sendOk(res, sanitizeShipmentForDriver(shipment));
});

export const shipmentsPickupController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'driver', req.auth?.userId);
  if (!['assigned', 'arrived_pickup'].includes(shipment.status)) {
    throw new ConflictError('INVALID_STATE', 'حالة غير صالحة', 'Invalid pickup state.');
  }
  const suppliedOtp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
  if (suppliedOtp && shipment.pickupOtp !== suppliedOtp) {
    throw new HttpError(400, 'OTP_INVALID', 'رمز الاستلام غير صحيح', 'Invalid pickup code.');
  }
  shipment.status = 'in_transit';
  if (req.body?.photoUrl) {
    shipment.proofs.pickupPhotoUrl = req.body.photoUrl;
  }
  shipment.statusHistory.push(pushedHistory('in_transit', req.auth?.userId));
  await shipment.save();
  emitShipmentStatus(shipment.id, shipment.status);
  sendOk(res, sanitizeShipmentForDriver(shipment));
});

export const shipmentsArrivedDropController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'driver', req.auth?.userId);
  if (!['assigned', 'arrived_pickup', 'picked_up', 'in_transit'].includes(shipment.status)) {
    throw new ConflictError('INVALID_STATE', 'حالة غير صالحة', 'Invalid state.');
  }

  shipment.status = 'arrived_dropoff';
  shipment.statusHistory.push(pushedHistory('arrived_dropoff', req.auth?.userId));
  await shipment.save();
  emitShipmentStatus(shipment.id, shipment.status);
  sendOk(res, sanitizeShipmentForDriver(shipment));
});

export const shipmentsDeliverController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'driver', req.auth?.userId);
  if (!['assigned', 'arrived_pickup', 'picked_up', 'in_transit', 'arrived_dropoff'].includes(shipment.status)) {
    throw new ConflictError('INVALID_STATE', 'حالة غير صالحة', 'Invalid delivery state.');
  }
  // Delivery OTP is optional so drivers are never blocked at the customer's door;
  // validate only when an OTP was explicitly supplied.
  const suppliedOtp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
  if (suppliedOtp && shipment.deliveryOtp !== suppliedOtp) {
    throw new HttpError(400, 'OTP_INVALID', 'رمز التسليم غير صحيح', 'Invalid delivery code.');
  }

  shipment.status = 'delivered';
  if (req.body?.photoUrl) shipment.proofs.deliveryPhotoUrl = req.body.photoUrl;
  if (req.body?.signatureUrl) shipment.proofs.signatureUrl = req.body.signatureUrl;
  if (typeof req.body?.note === 'string' && req.body.note.trim()) {
    shipment.dropoff.notes = [shipment.dropoff.notes, req.body.note.trim()].filter(Boolean).join(' | ');
  }
  if (shipment.payment.method === 'cash_on_delivery') {
    shipment.payment.status = 'captured';
    shipment.payment.paidAt = new Date();
  }

  shipment.statusHistory.push(pushedHistory('delivered', req.auth?.userId));
  await shipment.save();
  emitShipmentStatus(shipment.id, shipment.status);

  await notificationQueue
    ?.add('delivered', {
      shipmentId: shipment.id,
      trackingCode: shipment.trackingCode,
      receiverPhone: shipment.receiver?.phone as string | undefined,
    })
    .catch(() => undefined);

  const driverMongo = shipment.driverId ? await DriverModel.findById(shipment.driverId) : undefined;
  if (driverMongo) {
    const payout = shipment.pricing.driverPayout;
    await DriverModel.findByIdAndUpdate(driverMongo._id, {
      $inc: { 'earnings.available': payout, 'earnings.totalEarned': payout },
    }).exec();
  }

  sendOk(res, sanitizeShipmentForDriver(shipment));
});

export const shipmentsDisputeController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'either', req.auth?.userId);
  if (['delivered', 'cancelled'].includes(shipment.status)) {
    throw new ConflictError('INVALID_STATE', 'لا يمكن الطعن الآن', 'Cannot dispute now.');
  }
  shipment.status = 'disputed';
  shipment.dispute = {
    reason: req.body.reason,
    photoUrls: req.body.photoUrls,
    openedAt: new Date(),
    resolved: false,
    resolution: undefined,
    refundAmount: undefined,
    resolvedAt: undefined,
  };
  shipment.statusHistory.push(pushedHistory('disputed'));
  await shipment.save();
  emitShipmentStatus(shipment.id, shipment.status);
  sendOk(res, sanitizeShipmentForDriver(shipment));
});

export const shipmentsLinkLabelController = asyncHandler(async (req: Request, res: Response) => {
  const shipment = await shipmentForRoles(req.params.id, 'sender', req.auth?.userId);
  const code = String(req.body?.labelCode ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,40}$/.test(code)) throw new ValidationError('رقم ملصق غير صالح', 'Invalid label code.');
  const taken = () => new ConflictError('LABEL_TAKEN', 'الملصق مربوط بطلب آخر', 'Label already linked.');
  if (await ShipmentModel.exists({ labelCode: code, _id: { $ne: shipment._id } })) throw taken();
  shipment.labelCode = code;
  await shipment.save().catch((e: { code?: number }) => {
    throw e.code === 11000 ? taken() : e;
  });
  sendOk(res, { id: shipment.id, labelCode: code });
});

export const shipmentsByLabelController = asyncHandler(async (req: Request, res: Response) => {
  const found = await ShipmentModel.findOne({ labelCode: String(req.params.code).trim().toUpperCase() });
  if (!found) throw new NotFoundError();
  await shipmentForRoles(found.id, 'either', req.auth?.userId);
  sendOk(res, { id: found.id, trackingCode: found.trackingCode });
});

/**
 * Driver Quick Scan & Pickup (`POST /shipments/driver/scan-pickup`):
 * - If sticker `labelCode` is already linked to a shipment, immediately assigns it to this driver
 *   and transitions status to `picked_up`.
 * - If sticker is NOT linked yet, returns `{ mode: 'unlinked', labelCode }` so the driver can
 *   fill the quick 4-field pickup form and create the shipment immediately in their custody.
 */
export const shipmentsDriverScanPickupController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw new ForbiddenError();
  const driver = await ensureDriverProfile(req.auth.userId);
  if (!driver) throw new NotFoundError('DRIVER_PROFILE_REQUIRED', 'تسجيل السائق غير موجود', 'Driver profile missing.');

  const code = String(req.body.labelCode ?? '').trim().toUpperCase();
  const shipment = await ShipmentModel.findOne({
    $or: [{ labelCode: code }, { trackingCode: code }],
  });

  if (!shipment) {
    sendOk(res, { mode: 'unlinked', labelCode: code });
    return;
  }

  if (['delivered', 'cancelled'].includes(shipment.status)) {
    throw new ConflictError(
      'SHIPMENT_CLOSED',
      'هذه الشحنة مكتملة أو ملغاة مسبقاً',
      'This shipment is already delivered or cancelled.',
    );
  }

  if (['pending', 'assigned', 'arrived_pickup'].includes(shipment.status)) {
    shipment.driverId = driver._id;
    shipment.status = 'picked_up';
    shipment.statusHistory.push(pushedHistory('picked_up', req.auth.userId));
    await shipment.save();
    emitShipmentStatus(shipment.id, shipment.status);

    const enriched = await enrichShipmentDoc(shipment, { stripOtps: 'all' });
    sendOk(res, { mode: 'picked_up', shipment: enriched });
    return;
  }

  const enriched = await enrichShipmentDoc(shipment, { stripOtps: 'all' });
  sendOk(res, { mode: 'already_picked_up', shipment: enriched });
});

/**
 * Driver Quick Create & Pickup (`POST /shipments/driver/quick-create`):
 * Creates a shipment on the spot when a driver scans an unlinked pre-printed sticker from a merchant,
 * placing it immediately in the driver's custody with status `picked_up`.
 */
export const shipmentsDriverQuickCreateController = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw new ForbiddenError();
  const driver = await ensureDriverProfile(req.auth.userId);
  if (!driver) throw new NotFoundError('DRIVER_PROFILE_REQUIRED', 'تسجيل السائق غير موجود', 'Driver profile missing.');

  const labelCode =
    typeof req.body.labelCode === 'string' && req.body.labelCode.trim()
      ? req.body.labelCode.trim().toUpperCase()
      : undefined;
  if (labelCode) {
    const taken = await ShipmentModel.exists({ labelCode });
    if (taken) {
      throw new ConflictError('LABEL_TAKEN', 'الملصق مربوط بطلب آخر مسبقاً', 'Label already linked to another shipment.');
    }
  }

  let trackingCode = generateTrackingCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const exists = await ShipmentModel.exists({ trackingCode });
    if (!exists) break;
    trackingCode = generateTrackingCode();
  }

  const city = String(req.body.city ?? 'baghdad').trim().toLowerCase();
  const area = String(req.body.area ?? '').trim();
  const street = typeof req.body.street === 'string' ? req.body.street.trim() : undefined;
  const merchantName = String(req.body.merchantName ?? '').trim();
  const receiverPhone = normalizePhone(String(req.body.receiverPhone ?? ''));
  const receiverName =
    typeof req.body.receiverName === 'string' && req.body.receiverName.trim()
      ? req.body.receiverName.trim()
      : receiverPhone;
  const totalPrice = Math.max(0, Math.round(Number(req.body.totalPrice ?? 0)));
  const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : '';

  const loc =
    driver.currentLocation?.lat != null && driver.currentLocation?.lng != null
      ? { lat: driver.currentLocation.lat, lng: driver.currentLocation.lng }
      : { lat: 33.3152, lng: 44.3661 };

  const shipment = await ShipmentModel.create({
    trackingCode,
    ...(labelCode ? { labelCode } : {}),
    senderId: new mongoose.Types.ObjectId(req.auth.userId),
    driverId: driver._id,
    pickup: {
      city,
      area: merchantName,
      notes: `التاجر: ${merchantName}`,
      location: loc,
    },
    dropoff: {
      city,
      area,
      ...(street ? { street } : {}),
      ...(notes ? { notes } : {}),
      location: loc,
    },
    receiver: {
      name: receiverName,
      phone: receiverPhone,
    },
    package: {
      type: 'small',
      weightTier: 'medium',
      description: [merchantName ? `التاجر: ${merchantName}` : '', notes].filter(Boolean).join(' — ') || undefined,
      declaredValue: totalPrice,
    },
    service: 'standard',
    pricing: {
      base: totalPrice,
      distance: 0,
      surcharge: 0,
      surge: 0,
      total: totalPrice,
      driverPayout: totalPrice,
    },
    payment: {
      method: 'cash_on_delivery',
      status: 'pending',
    },
    status: 'picked_up',
    statusHistory: [
      {
        status: 'picked_up',
        at: new Date(),
        by: new mongoose.Types.ObjectId(req.auth.userId),
      },
    ],
    pickupOtp: otpGenerator(),
    deliveryOtp: otpGenerator(),
    proofs: {},
    etaMinutes: 30,
  });

  emitShipmentStatus(shipment.id, 'picked_up');
  const enriched = await enrichShipmentDoc(shipment, { stripOtps: 'all' });
  sendOk(res, { mode: 'created_and_picked_up', shipment: enriched }, 201);
});
