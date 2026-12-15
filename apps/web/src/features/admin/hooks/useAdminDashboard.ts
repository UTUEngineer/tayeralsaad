import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { fetchAdminDriversApi, fetchAdminOverviewRawApi } from "@/features/admin/api";
import type { ActivityItem } from "@/features/admin/mock/data";
import type { AdminStats } from "@/features/admin/schemas";
import { useAuthStore } from "@/features/auth/store";

import { useAdminOrdersQuery, useAdminStatsQuery } from "./queries";

export type OrdersTimePoint = { label: string; orders: number };
export type RevenueByCity = { city: string; revenue: number };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function useAdminDashboard() {
  const token = useAuthStore((s) => s.accessToken);
  const { data, isLoading, isFetching, error, refetch } = useAdminStatsQuery();
  const ordersQ = useAdminOrdersQuery();
  const overviewQ = useQuery({
    queryKey: ["admin", "overview-raw"],
    queryFn: fetchAdminOverviewRawApi,
    enabled: !!token,
    retry: false,
  });
  const driversQ = useQuery({
    queryKey: ["admin", "drivers"],
    queryFn: fetchAdminDriversApi,
    enabled: !!token,
    retry: false,
  });

  const stats: AdminStats | null = data ?? null;
  const loading = isLoading || (isFetching && !data);
  const errStr = error instanceof Error ? error.message : null;
  const orders = ordersQ.data ?? [];

  const ordersSeriesDaily: OrdersTimePoint[] = useMemo(() => {
    const counts = new Map<string, number>(WEEKDAYS.map((d) => [d, 0]));
    for (const o of orders) {
      const day = WEEKDAYS[new Date(o.createdAt).getDay()] ?? "Mon";
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => ({
      label,
      orders: counts.get(label) ?? 0,
    }));
  }, [orders]);

  const statusDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of orders) {
      const st = String(o.status || "PENDING").toUpperCase();
      counts.set(st, (counts.get(st) ?? 0) + 1);
    }
    if (counts.size === 0) {
      return [{ name: "PENDING", value: 0 }];
    }
    return Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
  }, [orders]);

  const revenueByCity: RevenueByCity[] = useMemo(() => {
    const byCity = new Map<string, number>();
    for (const o of orders) {
      const city = o.city?.name || "baghdad";
      byCity.set(city, (byCity.get(city) ?? 0) + (o.price ?? 0));
    }
    return Array.from(byCity.entries())
      .map(([city, revenue]) => ({ city, revenue }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);
  }, [orders]);

  const activity: ActivityItem[] = useMemo(() => {
    return orders.slice(0, 8).map((o) => ({
      id: o.id,
      kind: "order",
      title: `طلب ${o.trackingCode || o.id}`,
      detail: `${o.pickupAddress} → ${o.dropAddress} (${o.status})`,
      at: o.createdAt,
    }));
  }, [orders]);

  const kpi = useMemo(() => {
    const ov = overviewQ.data;
    const drivers = driversQ.data ?? [];
    const driversOnline = drivers.filter((d) => d.isOnline).length;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayOrders = orders.filter((o) => new Date(o.createdAt).getTime() >= todayStart.getTime());
    const revenueToday = todayOrders.reduce((sum, o) => sum + (o.price ?? 0), 0);

    return {
      senders: ov?.totalUsers ?? stats?.users ?? 0,
      driversOnline,
      driversTotal: ov?.totalDrivers ?? drivers.length,
      ordersToday: todayOrders.length,
      ordersYesterdayPct: 0,
      revenueToday,
      revenueYesterdayPct: 0,
      pendingDisputes: ov?.openDisputes ?? 0,
      platformRating: 5,
    };
  }, [overviewQ.data, driversQ.data, orders, stats?.users]);

  return {
    stats,
    loading,
    error: errStr,
    refresh: () => {
      void refetch();
      void ordersQ.refetch();
      void overviewQ.refetch();
      void driversQ.refetch();
    },
    kpi,
    ordersSeriesDaily,
    statusDistribution,
    revenueByCity,
    activity,
  };
}
