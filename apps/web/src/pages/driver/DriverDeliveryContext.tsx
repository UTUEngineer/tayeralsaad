import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useDriverOrdersQuery } from "@/features/drivers/hooks";
import type { OrderDTO } from "@/features/orders/schemas";
import type { ActiveDelivery, AvailableOffer, DeliveryStep } from "@/pages/driver/driverMock";

const STEPS: DeliveryStep[] = [
  "navigate_pickup",
  "arrived_pickup",
  "picked_up",
  "navigate_delivery",
  "arrived_delivery",
  "delivered",
];

function statusToStep(status?: string): DeliveryStep {
  switch (String(status ?? "").toUpperCase()) {
    case "ASSIGNED":
    case "ACCEPTED":
      return "navigate_pickup";
    case "ARRIVED_PICKUP":
      return "arrived_pickup";
    case "PICKED_UP":
      return "picked_up";
    case "IN_TRANSIT":
      return "navigate_delivery";
    case "ARRIVED_DROPOFF":
      return "arrived_delivery";
    case "DELIVERED":
      return "delivered";
    default:
      return "navigate_pickup";
  }
}

function orderDtoToActive(o: OrderDTO): ActiveDelivery {
  const rec = o as OrderDTO & { recipientName?: string; recipientPhone?: string };
  return {
    id: o.id,
    trackingCode: o.trackingCode || o.id,
    pickupLabel: o.pickupAddress,
    dropLabel: o.dropAddress,
    senderName: o.sender.name,
    senderPhone: o.sender.phone ?? "",
    recipientName: rec.recipientName ?? "",
    recipientPhone: rec.recipientPhone ?? "",
    packageType: o.packageType,
    earnings: o.price,
    currency: "IQD",
    currentStep: statusToStep(o.status),
  };
}

function offerToActive(o: AvailableOffer): ActiveDelivery {
  return {
    id: o.id,
    trackingCode: o.id,
    pickupLabel: o.pickupLabel,
    dropLabel: o.dropLabel,
    senderName: o.senderName,
    senderPhone: "",
    recipientName: "",
    recipientPhone: "",
    packageType: o.packageType,
    earnings: o.estimatedEarnings,
    currency: o.currency || "IQD",
    currentStep: "navigate_pickup",
  };
}

type Ctx = {
  delivery: ActiveDelivery | null;
  advanceStep: () => void;
  setStep: (s: DeliveryStep) => void;
  clearDelivery: () => void;
  startFromOffer: (o: AvailableOffer) => void;
  setDelivery: (d: ActiveDelivery | null) => void;
};

const DriverDeliveryContext = createContext<Ctx | null>(null);

export function DriverDeliveryProvider({ children }: { children: ReactNode }) {
  const [delivery, setDelivery] = useState<ActiveDelivery | null>(null);
  // Fetch once on mount (real-time updates come via Socket.IO + AvailableOrdersTab polling)
  const ordersQuery = useDriverOrdersQuery(false);

  useEffect(() => {
    const active = ordersQuery.data?.myDeliveries?.[0];
    if (active) {
      setDelivery(orderDtoToActive(active));
    } else if (ordersQuery.isFetched && !ordersQuery.isError) {
      setDelivery(null);
    }
  }, [ordersQuery.data, ordersQuery.isFetched, ordersQuery.isError]);

  const advanceStep = useCallback(() => {
    setDelivery((d) => {
      if (!d) return d;
      const i = STEPS.indexOf(d.currentStep);
      if (i < 0 || i >= STEPS.length - 1) return d;
      return { ...d, currentStep: STEPS[i + 1]! };
    });
  }, []);

  const setStep = useCallback((step: DeliveryStep) => {
    setDelivery((d) => (d ? { ...d, currentStep: step } : d));
  }, []);

  const clearDelivery = useCallback(() => setDelivery(null), []);

  const startFromOffer = useCallback((o: AvailableOffer) => {
    setDelivery(offerToActive(o));
  }, []);

  const value = useMemo(
    () => ({
      delivery,
      advanceStep,
      setStep,
      clearDelivery,
      startFromOffer,
      setDelivery,
    }),
    [delivery, advanceStep, setStep, clearDelivery, startFromOffer],
  );

  return <DriverDeliveryContext.Provider value={value}>{children}</DriverDeliveryContext.Provider>;
}

export function useActiveDelivery() {
  const ctx = useContext(DriverDeliveryContext);
  if (!ctx) throw new Error("useActiveDelivery must be used within DriverDeliveryProvider");
  return ctx;
}
