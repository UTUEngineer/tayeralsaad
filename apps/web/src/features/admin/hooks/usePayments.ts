import { useCallback, useMemo } from "react";

import type { AdminPaymentRow } from "@/features/admin/mock/data";
import { useFinanceSummaryQuery, usePaymentTransactionsQuery } from "@/features/payments/hooks";
import type { FinanceSummary, PaymentTransactionRow } from "@/features/payments/schemas";

const emptySummary: FinanceSummary = {
  totalRevenue: 0,
  platformCommission: 0,
  driverPayoutsOwed: 0,
  refundsIssued: 0,
};

function toAdminRow(t: PaymentTransactionRow): AdminPaymentRow {
  return t;
}

export function usePayments() {
  const sumQ = useFinanceSummaryQuery();
  const txQ = usePaymentTransactionsQuery();

  const summary = useMemo(() => sumQ.data ?? emptySummary, [sumQ.data]);

  const transactions = useMemo(() => (txQ.data ?? []).map(toAdminRow), [txQ.data]);

  const refetch = useCallback(async () => {
    await Promise.all([sumQ.refetch(), txQ.refetch()]);
  }, [sumQ.refetch, txQ.refetch]);

  return {
    summary,
    transactions,
    refetch,
    loading: sumQ.isFetching || txQ.isFetching,
  };
}

export type { AdminPaymentRow };
