import {
  driverDocumentSchema,
  driverEarningsSchema,
  driverOrdersResponseSchema,
  driverStatsSchema,
  type EarningsRange,
} from "@/features/drivers/schemas";
import { orderDetailSchema, orderDtoSchema, type OrderDetail } from "@/features/orders/schemas";
import { shipmentToOrderDetail, shipmentToOrderDto, unwrap, type RawShipment } from "@/lib/api/adapters";
import { apiRequestUnchecked } from "@/lib/api/client";
import { uploadMultipart } from "@/lib/api/upload";
import axios from "axios";
import { z } from "zod";

function isNotFound(err: unknown): boolean {
  return axios.isAxiosError(err) && err.response?.status === 404;
}

/**
 * Driver orders: the driver's current job (GET /driver/active-shipment) plus the offers linked to
 * THIS driver (GET /shipments/feed). The API never returns other drivers' orders.
 * A 404 means the account has no driver profile yet, so there is nothing to show (not an error).
 */
export async function fetchDriverOrdersBundleApi() {
  try {
    const [activeRaw, feedRaw] = await Promise.all([
      apiRequestUnchecked<unknown>({ method: "GET", url: "/driver/active-shipment" }),
      apiRequestUnchecked<unknown>({ method: "GET", url: "/shipments/feed" }),
    ]);
    const active = unwrap<RawShipment | null>(activeRaw);
    const offers = unwrap<RawShipment[]>(feedRaw);
    return driverOrdersResponseSchema.parse({
      kind: "driver",
      myDeliveries: active ? [orderDtoSchema.parse(shipmentToOrderDto(active))] : [],
      available: offers.map((o) => orderDtoSchema.parse(shipmentToOrderDto(o))),
    });
  } catch (err) {
    if (isNotFound(err)) {
      return driverOrdersResponseSchema.parse({ kind: "driver", myDeliveries: [], available: [] });
    }
    throw err;
  }
}

/** Real API: PATCH /driver/online { isOnline }. */
export async function postDriverOnlineStatusApi(online: boolean) {
  await apiRequestUnchecked({
    method: "PATCH",
    url: "/driver/online",
    data: { isOnline: online },
  });
}

/** Real API: POST /driver/location { lat, lng }. */
export async function postDriverLocationApi(lat: number, lng: number) {
  await apiRequestUnchecked({
    method: "POST",
    url: "/driver/location",
    data: { lat, lng },
  });
}

/** Real API: POST /shipments/:id/accept. */
export async function postAcceptOrderApi(orderId: string) {
  await apiRequestUnchecked({ method: "POST", url: `/shipments/${orderId}/accept` });
}

/** MISSING CAPABILITY: the API has no "decline shipment" route. */
export async function postDeclineOrderApi(_orderId: string) {
  throw new Error("Declining a shipment is not supported by the API.");
}

type RawEarnings = {
  available?: number;
  pendingPayout?: number;
  totalEarned?: number;
  recent?: Array<{ trackingCode?: string; status?: string; pricing?: { total?: number; driverPayout?: number } }>;
};

/** Real API: GET /driver/earnings (raw balances + recent deliveries). */
export async function fetchDriverEarningsRawApi(): Promise<{
  available: number;
  pendingPayout: number;
  totalEarned: number;
  recent: Array<{ trackingCode: string; status: string; amount: number }>;
}> {
  const raw = await apiRequestUnchecked<unknown>({ method: "GET", url: "/driver/earnings" });
  const e = unwrap<RawEarnings>(raw);
  return {
    available: e.available ?? 0,
    pendingPayout: e.pendingPayout ?? 0,
    totalEarned: e.totalEarned ?? 0,
    recent: (e.recent ?? []).map((r) => ({
      trackingCode: r.trackingCode ?? "—",
      status: r.status ?? "delivered",
      amount: r.pricing?.driverPayout ?? r.pricing?.total ?? 0,
    })),
  };
}

/** Real API: POST /driver/payout/request */
export async function postDriverPayoutRequestApi() {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/driver/payout/request",
  });
  return unwrap<unknown>(raw);
}

export type AvailableDriver = {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string | null;
  isOnline: boolean;
  serviceCities: string[];
  vehicle: {
    type: string;
    plate: string;
    model: string;
    color: string;
  };
  rating: {
    average: number;
    count: number;
  };
  completedCount: number;
};

/** Real API: GET /drivers/available?city=<cityKey> -> { ok, data: { items, total } } */
export async function fetchAvailableDriversApi(city?: string): Promise<AvailableDriver[]> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "GET",
    url: "/drivers/available",
    params: city ? { city } : undefined,
  });
  const data = unwrap<{ items?: AvailableDriver[] }>(raw);
  return data.items ?? [];
}

/** Real API: GET /driver/earnings -> { available, pendingPayout, totalEarned, recent }. */
export async function fetchDriverEarningsApi(range: EarningsRange) {
  const raw = await apiRequestUnchecked<unknown>({ method: "GET", url: "/driver/earnings" });
  const e = unwrap<RawEarnings>(raw);
  const breakdown = (e.recent ?? []).map((r) => ({
    label: r.trackingCode ?? "—",
    amount: r.pricing?.total ?? 0,
  }));
  return driverEarningsSchema.parse({
    range,
    total: e.totalEarned ?? 0,
    currency: "IQD",
    breakdown,
  });
}

/**
 * MISSING CAPABILITY: the API has no driver stats aggregation endpoint. Returns
 * zeros so the UI renders rather than 404-ing.
 */
export async function fetchDriverStatsApi() {
  return driverStatsSchema.parse({
    completedToday: 0,
    completedWeek: 0,
    ratingAvg: 0,
    reviewCount: 0,
    todayEarnings: 0,
  });
}

type RawDriverProfile = {
  status?: string;
  documents?: { licenseUrl?: string; vehicleRegUrl?: string; driverIdUrl?: string; verifiedAt?: string };
};

export const DRIVER_DOC_SLOTS = [
  { id: "license", field: "licenseUrl", label: "Driver license" },
  { id: "vehicleReg", field: "vehicleRegUrl", label: "Vehicle registration" },
  { id: "driverId", field: "driverIdUrl", label: "Driver ID" },
] as const;

export type DriverDocField = (typeof DRIVER_DOC_SLOTS)[number]["field"];

/** Derived from GET /driver/me. Always returns the three required slots; absent ones are "missing". */
export async function fetchDriverDocumentsApi() {
  let profile: RawDriverProfile = {};
  try {
    profile = unwrap<RawDriverProfile>(await apiRequestUnchecked<unknown>({ method: "GET", url: "/driver/me" }));
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
  const d = profile.documents ?? {};
  const documents = DRIVER_DOC_SLOTS.map((slot) => {
    const url = d[slot.field];
    const status = !url
      ? ("missing" as const)
      : profile.status === "rejected"
        ? ("rejected" as const)
        : d.verifiedAt
          ? ("verified" as const)
          : ("pending" as const);
    return driverDocumentSchema.parse({ id: slot.id, label: slot.label, status, expiresAt: null, url: url ?? null });
  });
  return z.object({ documents: z.array(driverDocumentSchema) }).parse({ documents });
}

/** Uploads one file (POST /uploads) and returns its public URL. */
export async function uploadDriverDocumentFile(file: File, accessToken: string): Promise<string> {
  const fd = new FormData();
  fd.append("file", file);
  const raw = await uploadMultipart("/uploads", fd, accessToken);
  return unwrap<{ url: string }>(raw).url;
}

/** Real API: PATCH /driver/documents — sends only the documents the driver replaced. */
export async function patchDriverDocumentsApi(docs: Partial<Record<DriverDocField, string>>) {
  await apiRequestUnchecked({ method: "PATCH", url: "/driver/documents", data: docs });
}

export type DriverProfileSummary = {
  _id?: string;
  id?: string;
  status?: string;
  isOnline?: boolean;
  serviceCities?: string[];
  vehicle?: { type?: string; plate?: string; model?: string; color?: string };
  earnings?: { available?: number; pendingPayout?: number; totalEarned?: number };
  user?: {
    id: string;
    name: string;
    phone: string;
    avatarUrl: string | null;
    rating?: { average?: number; count?: number };
  } | null;
  stats?: {
    completedCount: number;
    activeCount: number;
  };
};

/** Real API: GET /driver/me — authenticated driver's own private profile & stats. */
export async function fetchDriverProfileApi(): Promise<DriverProfileSummary | null> {
  try {
    const raw = await apiRequestUnchecked<unknown>({ method: "GET", url: "/driver/me" });
    return unwrap<DriverProfileSummary>(raw);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Real API: GET /driver/shipments — authenticated driver's own private orders only. */
export async function fetchDriverHistoryApi(): Promise<OrderDetail[]> {
  try {
    const raw = await apiRequestUnchecked<unknown>({ method: "GET", url: "/driver/shipments" });
    const items = unwrap<RawShipment[]>(raw) ?? [];
    return items.map((s) => orderDetailSchema.parse(shipmentToOrderDetail(s)));
  } catch (err) {
    if (isNotFound(err)) return [];
    throw err;
  }
}
