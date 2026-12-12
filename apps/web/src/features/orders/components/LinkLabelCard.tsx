import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiRequestUnchecked } from "@/lib/api/client";
import { OrderQRScannerModal } from "./OrderQRScannerModal";

export function LinkLabelCard({ orderId }: { orderId: string }) {
  const [s, setS] = useState<{ labelCode?: string; pickupOtp?: string; deliveryOtp?: string }>({});
  const [scan, setScan] = useState(false);

  useEffect(() => {
    setS({});
    apiRequestUnchecked<any>({ method: "GET", url: `/shipments/${orderId}` })
      .then((r) => setS(r?.data ?? r))
      .catch(() => undefined);
  }, [orderId]);

  async function link(labelCode: string) {
    try {
      await apiRequestUnchecked({ method: "PATCH", url: `/shipments/${orderId}/label`, data: { labelCode } });
      setS((p) => ({ ...p, labelCode }));
      toast.success("تم ربط الملصق، الصقه على الشحنة");
    } catch {
      toast.error("تعذر ربط الملصق (قد يكون مربوطاً بطلب آخر)");
    }
  }

  return (
    <div dir="rtl" className="space-y-2 rounded-xl border p-3 text-sm">
      <p>الملصق: <b dir="ltr">{s.labelCode ?? "غير مربوط"}</b></p>
      <Button type="button" className="w-full" onClick={() => setScan(true)}>امسح الملصق</Button>
      {s.pickupOtp ? <p>رمز الاستلام (للسائق): <b>{s.pickupOtp}</b></p> : null}
      {s.deliveryOtp ? <p>رمز التسليم (أرسله للمستلم): <b>{s.deliveryOtp}</b></p> : null}
      <OrderQRScannerModal open={scan} onOpenChange={setScan} onScannedOrder={link} />
    </div>
  );
}
