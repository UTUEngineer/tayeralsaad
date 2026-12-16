import { z } from "zod";

import {
  adminStatsSchema,
  promotionSchema,
  type AdminStats,
} from "@/features/admin/schemas";
import type { OrderDTO } from "@/features/orders/schemas";
import { orderDtoSchema } from "@/features/orders/schemas";
import { shipmentToOrderDto, unwrap, type RawShipment } from "@/lib/api/adapters";
import { apiRequestUnchecked } from "@/lib/api/client";

export type RawAdminOverview = {
  totalUsers?: number;
  totalDrivers?: number;
  pendingShipments?: number;
  shipmentsInFlight?: number;
  completedToday?: number;
  openDisputes?: number;
};

/** Real API: GET /admin/overview -> raw counters. */
export async function fetchAdminOverviewRawApi(): Promise<RawAdminOverview> {
  const raw = await apiRequestUnchecked<unknown>({ method: "GET", url: "/admin/overview" });
  return unwrap<RawAdminOverview>(raw) ?? {};
}

export type RawAdminUser = {
  _id?: string;
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  status?: string;
  avatarUrl?: string | null;
  createdAt?: string;
};

/** Real API: GET /admin/users -> { ok, data: { items, total } }. */
export async function fetchAdminUsersApi(): Promise<RawAdminUser[]> {
  try {
    const raw = await apiRequestUnchecked<unknown>({
      method: "GET",
      url: "/admin/users",
      params: { page: 1, limit: 100 },
    });
    const data = unwrap<{ items?: RawAdminUser[] }>(raw);
    return data.items ?? [];
  } catch {
    return [];
  }
}

export type RawAdminDriver = {
  _id?: string;
  id?: string;
  status?: string;
  isOnline?: boolean;
  serviceCities?: string[];
  vehicle?: { type?: string; plate?: string; model?: string; color?: string };
  earnings?: { available?: number; pendingPayout?: number; totalEarned?: number };
  userId?:
    | string
    | {
        _id?: string;
        name?: string;
        phone?: string;
        avatarUrl?: string | null;
        rating?: { average?: number; count?: number };
      };
};

/** Real API: GET /admin/drivers -> { ok, data: { items, total } }. */
export async function fetchAdminDriversApi(): Promise<RawAdminDriver[]> {
  try {
    const raw = await apiRequestUnchecked<unknown>({
      method: "GET",
      url: "/admin/drivers",
      params: { page: 1, limit: 100 },
    });
    const data = unwrap<{ items?: RawAdminDriver[] }>(raw);
    return data.items ?? [];
  } catch {
    return [];
  }
}

/**
 * Real API: GET /admin/overview -> { ok, data: {...counters} }.
 */
export async function fetchAdminStatsApi(): Promise<AdminStats> {
  const o = await fetchAdminOverviewRawApi();
  const orders =
    (o.pendingShipments ?? 0) + (o.shipmentsInFlight ?? 0) + (o.completedToday ?? 0);
  return adminStatsSchema.parse({
    users: o.totalUsers ?? 0,
    orders,
    cities: 0,
    ordersByStatus: {},
    usersByRole: {},
  });
}

/** Real API: GET /admin/shipments -> { ok, data: { items, total } }. */
export async function fetchAdminOrdersApi(): Promise<OrderDTO[]> {
  try {
    const raw = await apiRequestUnchecked<unknown>({ method: "GET", url: "/admin/shipments" });
    const data = unwrap<{ items?: RawShipment[] }>(raw);
    return (data.items ?? []).map((s) => orderDtoSchema.parse(shipmentToOrderDto(s)));
  } catch {
    return [];
  }
}

/** Real API: POST /admin/users/:id/reset-password */
export async function adminResetUserPasswordApi(userId: string, newPassword: string): Promise<void> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: `/admin/users/${encodeURIComponent(userId)}/reset-password`,
    data: { newPassword },
  });
  unwrap(raw);
}

/** Real API: POST /admin/shipments/:id/assign */
export async function adminAssignShipmentDriverApi(shipmentId: string, driverId: string): Promise<void> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: `/admin/shipments/${encodeURIComponent(shipmentId)}/assign`,
    data: { driverId },
  });
  unwrap(raw);
}

/** Real API: PATCH /admin/drivers/:id/status */
export async function adminUpdateDriverStatusApi(
  driverId: string,
  status: "active" | "suspended" | "rejected" | "pending_review",
  reason?: string,
): Promise<void> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "PATCH",
    url: `/admin/drivers/${encodeURIComponent(driverId)}/status`,
    data: { status, ...(reason ? { reason } : {}) },
  });
  unwrap(raw);
}

/** Real API: POST /shipments/:id/cancel (admin allowed) */
export async function adminCancelShipmentApi(shipmentId: string, reason = "إلغاء من قبل الإدارة"): Promise<void> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: `/shipments/${encodeURIComponent(shipmentId)}/cancel`,
    data: { reason },
  });
  unwrap(raw);
}

/** Real API: POST /shipments/:id/dispute (admin allowed) */
export async function adminDisputeShipmentApi(shipmentId: string, reason = "تم فتح نزاع بواسطة الإدارة"): Promise<void> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: `/shipments/${encodeURIComponent(shipmentId)}/dispute`,
    data: { reason, photoUrls: [] },
  });
  unwrap(raw);
}

/** Real API: POST /admin/disputes/:id/resolve */
export async function adminResolveDisputeApi(
  shipmentId: string,
  resolution: string,
  refundAmount?: number,
): Promise<void> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: `/admin/disputes/${encodeURIComponent(shipmentId)}/resolve`,
    data: { resolution, ...(refundAmount !== undefined ? { refundAmount } : {}) },
  });
  unwrap(raw);
}

/** Real API: POST /admin/payouts/:id/process */
export async function adminProcessPayoutApi(payoutId: string, status: "paid" | "failed"): Promise<void> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: `/admin/payouts/${encodeURIComponent(payoutId)}/process`,
    data: { status },
  });
  unwrap(raw);
}

/** MISSING CAPABILITY: no promotions endpoint on the API. */
export async function fetchPromotionsApi() {
  return z.array(promotionSchema).parse([]);
}
