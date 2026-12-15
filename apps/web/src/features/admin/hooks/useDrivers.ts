import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import { fetchAdminDriversApi, type RawAdminDriver } from "@/features/admin/api";
import type { AdminDriverRow } from "@/features/admin/mock/data";
import { useAuthStore } from "@/features/auth/store";

function mapDriver(d: RawAdminDriver): AdminDriverRow {
  const userObj = typeof d.userId === "object" && d.userId ? d.userId : null;
  const rawStatus = String(d.status ?? "active").toLowerCase();
  const verification: AdminDriverRow["verification"] =
    rawStatus === "active"
      ? "verified"
      : rawStatus === "rejected"
        ? "rejected"
        : "pending";
  const status: AdminDriverRow["status"] =
    rawStatus === "suspended"
      ? "suspended"
      : d.isOnline
        ? "online"
        : "offline";
  const vehicleParts = [d.vehicle?.type, d.vehicle?.model, d.vehicle?.plate]
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter(Boolean);

  return {
    id: String(d._id ?? d.id ?? ""),
    name: userObj?.name ?? "سائق طير السعد",
    vehicle: vehicleParts.join(" · ") || "—",
    city: d.serviceCities?.[0] ?? "baghdad",
    status,
    verification,
    deliveries: 0,
    rating: userObj?.rating?.average ?? 0,
    earnings: d.earnings?.totalEarned ?? 0,
    avatarUrl: userObj?.avatarUrl ?? null,
  };
}

export function useDrivers() {
  const token = useAuthStore((s) => s.accessToken);
  const [query, setQuery] = useState("");

  const q = useQuery({
    queryKey: ["admin", "drivers"],
    queryFn: fetchAdminDriversApi,
    enabled: !!token,
    retry: false,
  });

  const allRows = useMemo(() => (q.data ?? []).map(mapDriver), [q.data]);

  const rows = useMemo(() => {
    if (!query.trim()) return allRows;
    const qq = query.toLowerCase();
    return allRows.filter(
      (d) =>
        d.name.toLowerCase().includes(qq) ||
        d.city.toLowerCase().includes(qq) ||
        d.vehicle.toLowerCase().includes(qq) ||
        d.id.includes(qq),
    );
  }, [allRows, query]);

  const pendingApplications = useMemo(
    () => allRows.filter((d) => d.verification === "pending"),
    [allRows],
  );

  const refetch = useCallback(async () => {
    await q.refetch();
  }, [q]);

  return { rows, pendingApplications, query, setQuery, refetch, loading: q.isFetching };
}

export type { AdminDriverRow };
