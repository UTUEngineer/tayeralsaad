import type { QuoteResponse } from '@tayralsaad/types';

import { CityModel } from '../models/City.js';
import { NotFoundError } from '../utils/httpError.js';

import { etaMinutes, haversineKm } from './geo.js';

async function resolveCityBaseFare(cityKey: string): Promise<number> {
  const key = cityKey.trim().toLowerCase();
  const doc = await CityModel.findOne({ key, active: true }).lean();

  if (!doc) {
    throw new NotFoundError(
      'CITY_NOT_READY',
      'الخدمة غير متاحة في هذه المدينة حالياً',
      'Delivery is unavailable in this city yet.',
    );
  }

  return Math.round(doc.pricing.baseFare);
}

/**
 * Fixed / manual pricing — NO distance multiplier and NO surge.
 * Uses the exact price specified by the merchant (`customPrice` / `declaredValue`),
 * or falls back to the city's fixed `baseFare` when no manual price is provided.
 */
export async function quoteShipment(input: {
  pickupCity: string;
  pickup: { lat: number; lng: number };
  dropoff: { lat: number; lng: number };
  packageType: string;
  service: string;
  customPrice?: number | undefined;
}): Promise<QuoteResponse> {
  const fixedBaseFare = await resolveCityBaseFare(input.pickupCity);
  const distanceKm = haversineKm(input.pickup, input.dropoff);

  const hasCustomPrice =
    typeof input.customPrice === 'number' && Number.isFinite(input.customPrice) && input.customPrice >= 0;

  const total = hasCustomPrice ? Math.round(input.customPrice!) : fixedBaseFare;
  const driverPayout = Math.floor(total * 0.8);

  return {
    pricing: {
      base: total,
      distance: 0,
      surcharge: 0,
      surge: 0,
      total,
      driverPayout,
    },
    etaMinutes: etaMinutes(distanceKm),
  };
}
