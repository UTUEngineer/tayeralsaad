import mongoose from 'mongoose';

import { DriverModel } from '../models/Driver.js';
import { ShipmentModel } from '../models/Shipment.js';
import { getIo } from '../sockets/io.js';

import { syncMissingDriverProfiles } from './driverProfileService.js';
import { notifyUserPush } from './expoPushNotifications.js';
import { haversineKm } from './geo.js';

type LatLng = { lat: number; lng: number };

/**
 * Picks the driver a new shipment is linked to when the sender didn't choose a specific driver.
 * Priority:
 * 1) Online active drivers serving the pickup city (nearest to pickup)
 * 2) Online active drivers in any city (nearest to pickup)
 * 3) Any active driver serving the pickup city (nearest to pickup)
 * 4) Any active driver (nearest to pickup)
 */
export async function pickDriverForShipment(cityKey: string, pickup: LatLng): Promise<string | null> {
  await syncMissingDriverProfiles();

  const normalizedCity = cityKey.trim().toLowerCase();
  const candidates = await DriverModel.find({ status: 'active' }).lean();
  if (candidates.length === 0) return null;

  const scored = candidates.map((d) => {
    const loc = d.currentLocation;
    const dist =
      loc?.lat != null && loc?.lng != null
        ? haversineKm(pickup, { lat: loc.lat, lng: loc.lng })
        : Infinity;
    const servesCity = (d.serviceCities ?? []).some((c) => c.trim().toLowerCase() === normalizedCity);
    return {
      id: d._id!.toString(),
      online: d.isOnline ? 0 : 1,
      cityRank: servesCity ? 0 : 1,
      dist,
    };
  });

  scored.sort((a, b) => a.online - b.online || a.cityRank - b.cityRank || a.dist - b.dist);
  return scored[0]!.id;
}

/** Validates that a driver id belongs to an approved driver (used when the sender picks a driver). */
export async function isAssignableDriver(driverId: string): Promise<boolean> {
  if (!mongoose.isValidObjectId(driverId)) return false;
  return !!(await DriverModel.exists({ _id: driverId, status: 'active' }));
}

/**
 * Notifies the target driver(s) in real time via Socket.IO:
 * - If the shipment is linked to a specific driver (`shipment.driverId`), emits ONLY to `driver:<id>`.
 * - If the shipment is unassigned (`!shipment.driverId`), broadcasts to `drivers:online` so all
 *   online drivers see the open order immediately and the nearest/fastest driver can accept it.
 */
export async function notifyAssignedDriver(shipmentId: string): Promise<void> {
  const shipment = await ShipmentModel.findById(shipmentId).lean();
  if (!shipment || shipment.status !== 'pending') return;

  const payload = {
    shipment: {
      _id: shipment._id!.toString(),
      trackingCode: shipment.trackingCode,
      driverId: shipment.driverId ? shipment.driverId.toString() : null,
      pickup: shipment.pickup,
      dropoff: { city: shipment.dropoff.city, area: shipment.dropoff.area },
      pricing: shipment.pricing,
      etaMinutes: shipment.etaMinutes ?? null,
      service: shipment.service,
    },
  };

  if (shipment.driverId) {
    getIo()?.to(`driver:${shipment.driverId.toString()}`).emit('driver:new_request', payload);
    const assignedDriver = await DriverModel.findById(shipment.driverId).select({ userId: 1 }).lean();
    if (assignedDriver?.userId) {
      void notifyUserPush(assignedDriver.userId.toString(), {
        title: 'طلب توصيل جديد موجّه لك',
        body: `شحنة ${shipment.trackingCode}: من ${shipment.pickup.area} إلى ${shipment.dropoff.area}`,
        data: { shipmentId: shipment._id!.toString(), trackingCode: shipment.trackingCode, type: 'driver_new_request' },
      });
    }
  } else {
    getIo()?.to('drivers:online').emit('driver:new_request', payload);
    const onlineDrivers = await DriverModel.find({ status: 'active', isOnline: true })
      .select({ userId: 1 })
      .limit(30)
      .lean();
    for (const d of onlineDrivers) {
      if (d.userId) {
        void notifyUserPush(d.userId.toString(), {
          title: 'طلب توصيل جديد متاح',
          body: `شحنة ${shipment.trackingCode}: من ${shipment.pickup.area} إلى ${shipment.dropoff.area}`,
          data: { shipmentId: shipment._id!.toString(), trackingCode: shipment.trackingCode, type: 'driver_new_request' },
        });
      }
    }
  }
}
