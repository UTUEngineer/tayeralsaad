import { useCallback, useEffect, useState } from "react";

import { useAuthStore } from "@/features/auth/store";
import { fetchDriverEarningsRawApi, postDriverPayoutRequestApi } from "@/features/drivers/api";
import type { EarningsDay, TransactionRow } from "@/pages/driver/driverMock";

export type EarningsSummary = {
  weeklyTotal: number;
  baseFare: number;
  distanceBonus: number;
  tips: number;
  balance: number;
  pendingPayout: number;
  nextPayoutDate: string;
  currency: string;
};

const EMPTY_DAYS: EarningsDay[] = [
  { day: "Mon", amount: 0 },
  { day: "Tue", amount: 0 },
  { day: "Wed", amount: 0 },
  { day: "Thu", amount: 0 },
  { day: "Fri", amount: 0 },
  { day: "Sat", amount: 0 },
  { day: "Sun", amount: 0 },
];

export function useEarnings() {
  const token = useAuthStore((s) => s.accessToken);
  const [days, setDays] = useState<EarningsDay[]>(EMPTY_DAYS);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [summary, setSummary] = useState<EarningsSummary>({
    weeklyTotal: 0,
    baseFare: 0,
    distanceBonus: 0,
    tips: 0,
    balance: 0,
    pendingPayout: 0,
    nextPayoutDate: "—",
    currency: "IQD",
  });
  const [loading, setLoading] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);

  const refresh = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const data = await fetchDriverEarningsRawApi();
      const txRows: TransactionRow[] = data.recent.map((r, i) => ({
        id: `${r.trackingCode}-${i}`,
        date: r.status,
        description: `شحنة ${r.trackingCode}`,
        amount: r.amount,
        type: "credit",
      }));
      setTransactions(txRows);

      // Put totalEarned in today's weekday slot for a real non-mock chart baseline
      const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const todayName = weekdayNames[new Date().getDay()] ?? "Mon";
      setDays(
        EMPTY_DAYS.map((d) => ({
          ...d,
          amount: d.day === todayName ? data.totalEarned : 0,
        })),
      );

      setSummary({
        weeklyTotal: data.totalEarned,
        baseFare: data.totalEarned,
        distanceBonus: 0,
        tips: 0,
        balance: data.available,
        pendingPayout: data.pendingPayout,
        nextPayoutDate: data.pendingPayout > 0 ? "قيد المراجعة" : "عند الطلب",
        currency: "IQD",
      });
    } catch {
      /* keep empty zero state rather than mock Malaysian numbers */
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const requestPayout = useCallback(async () => {
    setRequestingPayout(true);
    try {
      await postDriverPayoutRequestApi();
      await refresh();
    } finally {
      setRequestingPayout(false);
    }
  }, [refresh]);

  return { days, transactions, summary, loading, requestingPayout, refresh, requestPayout };
}
