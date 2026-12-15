import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import { fetchAdminUsersApi, type RawAdminUser } from "@/features/admin/api";
import type { AdminUserRow } from "@/features/admin/mock/data";
import { useAuthStore } from "@/features/auth/store";

function mapUser(u: RawAdminUser): AdminUserRow {
  const rawStatus = String(u.status ?? "active").toLowerCase();
  const status: AdminUserRow["status"] =
    rawStatus === "banned" ? "banned" : rawStatus === "suspended" ? "suspended" : "active";
  return {
    id: String(u._id ?? u.id ?? ""),
    name: u.name ?? "مستخدم",
    email: u.email ?? "",
    phone: u.phone ?? "",
    totalOrders: 0,
    totalSpent: 0,
    joinDate: u.createdAt ?? new Date().toISOString(),
    status,
    avatarUrl: u.avatarUrl ?? null,
  };
}

export function useUsers() {
  const token = useAuthStore((s) => s.accessToken);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("all");

  const q = useQuery({
    queryKey: ["admin", "users"],
    queryFn: fetchAdminUsersApi,
    enabled: !!token,
    retry: false,
  });

  const allRows = useMemo(() => (q.data ?? []).map(mapUser), [q.data]);

  const rows = useMemo(() => {
    let r = allRows;
    if (query.trim()) {
      const qq = query.toLowerCase();
      r = r.filter(
        (u) =>
          u.name.toLowerCase().includes(qq) ||
          u.email.toLowerCase().includes(qq) ||
          u.phone.includes(qq) ||
          u.id.includes(qq),
      );
    }
    if (status !== "all") r = r.filter((u) => u.status === status);
    return r;
  }, [allRows, query, status]);

  const refetch = useCallback(async () => {
    await q.refetch();
  }, [q]);

  return { rows, query, setQuery, status, setStatus, refetch, loading: q.isFetching };
}

export type { AdminUserRow };
