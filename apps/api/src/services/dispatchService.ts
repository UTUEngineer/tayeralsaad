import mongoose from 'mongoose';

import { DriverModel } from '../models/Driver.js';
import { ShipmentModel } from '../models/Shipment.js';
import { getIo } from '../sockets/io.js';

import { haversineKm } from './geo.js';

type LatLng = { lat: number; lng: number };

/**
 * Picks the driver a new shipment is linked to.
 * Only `active` (admin-approved) drivers serving the pickup city are candidates.
 * Online drivers win; among them the nearest to pickup (when a location is known).
 */
export async function pickDriverForShipment(cityKey: string, pickup: LatLng): Promise<string | null> {
  const candidates = await DriverModel.find({ status: 'active', serviceCities: cityKey }).lean();
  if (candidates.length === 0) return null;

  const scored = candidates.map((d) => {
    const loc = d.currentLocation;
    const dist = loc?.lat != null && loc?.lng != null ? haversineKm(pickup, { lat: loc.lat, lng: loc.lng }) : Infinity;
    return { id: d._id!.toString(), online: d.isOnline ? 0 : 1, dist };
  });
  scored.sort((a, b) => a.online - b.online || a.dist - b.dist);
  return scored[0]!.id;
}

/** Validates that a driver id belongs to an approved driver (used when the sender picks a driver). */
export async function isAssignableDriver(driverId: string): Promise<boolean> {
  if (!mongoose.isValidObjectId(driverId)) return false;
  return !!(await DriverModel.exists({ _id: driverId, status: 'active' }));
}

/** Notifies ONLY the driver the shipment is linked to — never a broadcast to other drivers. */
export async function notifyAssignedDriver(shipmentId: string): Promise<void> {
  const shipment = await ShipmentModel.findById(shipmentId).lean();
  if (!shipment?.driverId || shipment.status !== 'pending') return;

  getIo()?.to(`driver:${shipment.driverId.toString()}`).emit('driver:new_request', {
    shipment: {
      _id: shipment._id!.toString(),
      trackingCode: shipment.trackingCode,
      pickup: shipment.pickup,
      dropoff: { city: shipment.dropoff.city, area: shipment.dropoff.area },
      pricing: shipment.pricing,
      etaMinutes: shipment.etaMinutes ?? null,
      service: shipment.service,
    },
  });
}
