import { Camera, CheckCircle2, Loader2, PackagePlus, QrCode } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { driverKeys } from "@/features/drivers/hooks";
import { OrderQRScannerModal } from "@/features/orders/components";
import { unwrap } from "@/lib/api/adapters";
import { apiRequestUnchecked } from "@/lib/api/client";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPickedUp?: () => void;
};

const IRAQ_CITIES = [
  { key: "baghdad", ar: "بغداد", en: "Baghdad" },
  { key: "basra", ar: "البصرة", en: "Basra" },
  { key: "erbil", ar: "أربيل", en: "Erbil" },
  { key: "mosul", ar: "الموصل", en: "Mosul" },
  { key: "najaf", ar: "النجف", en: "Najaf" },
  { key: "karbala", ar: "كربلاء", en: "Karbala" },
  { key: "sulaymaniyah", ar: "السليمانية", en: "Sulaymaniyah" },
  { key: "kirkuk", ar: "كركوك", en: "Kirkuk" },
];

type ScanResult =
  | { mode: "picked_up" | "already_picked_up"; shipment: { trackingCode?: string } }
  | { mode: "unlinked"; labelCode: string };

export function DriverQuickScanModal({ open, onOpenChange, onPickedUp }: Props) {
  const { i18n } = useTranslation();
  const isAr = i18n.language.toLowerCase().startsWith("ar");
  const qc = useQueryClient();

  const [step, setStep] = useState<"scan" | "quick_create">("scan");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [labelCode, setLabelCode] = useState("");
  const [busy, setBusy] = useState(false);

  // Quick create form fields (when sticker is unlinked)
  const [merchantName, setMerchantName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [city, setCity] = useState("baghdad");
  const [area, setArea] = useState("");
  const [totalPrice, setTotalPrice] = useState("");
  const [notes, setNotes] = useState("");

  function resetAll() {
    setStep("scan");
    setLabelCode("");
    setMerchantName("");
    setReceiverPhone("");
    setCity("baghdad");
    setArea("");
    setTotalPrice("");
    setNotes("");
  }

  async function processCode(raw: string) {
    const clean = raw.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,40}$/.test(clean)) {
      toast.error(isAr ? "أدخل رمز ستيكر صالح (4 أحرف على الأقل)" : "Enter a valid sticker code (min 4 chars).");
      return;
    }
    setLabelCode(clean);
    setBusy(true);
    try {
      const res = await apiRequestUnchecked<unknown>({
        method: "POST",
        url: "/shipments/driver/scan-pickup",
        data: { labelCode: clean },
      });
      const data = unwrap<ScanResult>(res);
      if (data.mode === "unlinked") {
        toast.info(
          isAr
            ? "الستيكر غير مربوط بطلب مسبق — أدخل بيانات الشحنة السريعة لإضافتها لعهدتك فوراً"
            : "Unlinked sticker — fill quick details to pick up immediately.",
        );
        setStep("quick_create");
        return;
      }

      toast.success(
        isAr
          ? `تم استلام الشحنة ${data.shipment?.trackingCode ?? clean} وإضافتها لعهدتك!`
          : `Shipment ${data.shipment?.trackingCode ?? clean} picked up!`,
      );
      void qc.invalidateQueries({ queryKey: driverKeys.all });
      resetAll();
      onOpenChange(false);
      onPickedUp?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : isAr ? "تعذر قراءة الستيكر" : "Scan failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitQuickCreate() {
    const price = Number(totalPrice);
    if (!merchantName.trim() || receiverPhone.trim().length < 5 || !area.trim() || !Number.isFinite(price) || price < 0) {
      toast.error(isAr ? "يرجى إكمال الحقول المطلوبة (التاجر، رقم المستلم، المنطقة، المبلغ)" : "Please fill all required fields.");
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequestUnchecked<unknown>({
        method: "POST",
        url: "/shipments/driver/quick-create",
        data: {
          ...(labelCode.trim() ? { labelCode: labelCode.trim().toUpperCase() } : {}),
          merchantName: merchantName.trim(),
          receiverPhone: receiverPhone.trim(),
          city,
          area: area.trim(),
          totalPrice: Math.round(price),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        },
      });
      const data = unwrap<{ shipment?: { trackingCode?: string } }>(res);
      toast.success(
        isAr
          ? `تم إنشاء واستلام الشحنة ${data.shipment?.trackingCode ?? ""} وإضافتها لعهدتك!`
          : `Created & picked up ${data.shipment?.trackingCode ?? ""}!`,
      );
      void qc.invalidateQueries({ queryKey: driverKeys.all });
      resetAll();
      onOpenChange(false);
      onPickedUp?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : isAr ? "تعذر إنشاء الشحنة" : "Could not create shipment");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!v) resetAll();
          onOpenChange(v);
        }}
      >
        <DialogContent className="sm:max-w-md" dir={isAr ? "rtl" : "ltr"}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {step === "scan" ? <QrCode className="h-5 w-5 text-primary" /> : <PackagePlus className="h-5 w-5 text-primary" />}
              {step === "scan"
                ? isAr
                  ? "استلام شحنة جديدة (مسح ستيكر)"
                  : "Quick Scan & Pickup"
                : isAr
                  ? "تسجيل واستلام شحنة سريعة"
                  : "Quick Create & Pickup"}
            </DialogTitle>
            <DialogDescription>
              {step === "scan"
                ? isAr
                  ? "امسح الستيكر الملزوق على الطرد: إذا كان مربوطاً بطلب يُستلم فوراً، وإذا كان فارغاً يفتح نموذج التسجيل السريع."
                  : "Scan the sticker on the parcel: linked orders are picked up immediately; blank stickers open quick creation."
                : isAr
                  ? `الستيكر ${labelCode || "بدون رمز"} جاهز للربط والإضافة لعهدتك فوراً.`
                  : `Sticker ${labelCode || "N/A"} will be bound and added to your active custody.`}
            </DialogDescription>
          </DialogHeader>

          {step === "scan" ? (
            <div className="space-y-4">
              <Button
                type="button"
                size="lg"
                className="w-full min-h-12 gap-2 bg-[#2563eb] hover:bg-[#2563eb]/90"
                disabled={busy}
                onClick={() => setScannerOpen(true)}
              >
                <Camera className="h-5 w-5" />
                {isAr ? "فتح الكاميرا لمسح الستيكر" : "Open Camera to Scan Sticker"}
              </Button>

              <div className="space-y-2">
                <Label htmlFor="driver-scan-input">
                  {isAr ? "أو أدخل رقم الستيكر يدوياً / بقارئ USB" : "Or enter sticker code manually / USB"}
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="driver-scan-input"
                    dir="ltr"
                    value={labelCode}
                    onChange={(e) => setLabelCode(e.target.value.toUpperCase())}
                    placeholder="TSL-XXXX"
                    className="font-mono"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && labelCode.trim()) void processCode(labelCode);
                    }}
                  />
                  <Button type="button" disabled={busy || !labelCode.trim()} onClick={() => void processCode(labelCode)}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : isAr ? "فحص" : "Check"}
                  </Button>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full text-xs text-muted-foreground"
                onClick={() => setStep("quick_create")}
              >
                {isAr ? "تسجيل شحنة سريعة بدون ستيكر" : "Quick create without sticker"}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {labelCode ? (
                <div className="rounded-lg border bg-primary/5 px-3 py-2 text-xs font-medium">
                  {isAr ? "الستيكر:" : "Sticker:"} <b dir="ltr" className="font-mono">{labelCode}</b>
                </div>
              ) : null}

              <div className="space-y-1">
                <Label htmlFor="qc-merchant">{isAr ? "اسم التاجر / المرسل *" : "Merchant / Sender Name *"}</Label>
                <Input
                  id="qc-merchant"
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder={isAr ? "مثال: متجر سارة" : "e.g. Sara Store"}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="qc-phone">{isAr ? "رقم هاتف المستلم *" : "Receiver Phone *"}</Label>
                <Input
                  id="qc-phone"
                  dir="ltr"
                  inputMode="tel"
                  value={receiverPhone}
                  onChange={(e) => setReceiverPhone(e.target.value)}
                  placeholder="077XXXXXXXX"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="qc-city">{isAr ? "المحافظة *" : "City *"}</Label>
                  <NativeSelect id="qc-city" value={city} onChange={(e) => setCity(e.target.value)}>
                    {IRAQ_CITIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {isAr ? c.ar : c.en}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qc-area">{isAr ? "المنطقة *" : "Area *"}</Label>
                  <Input
                    id="qc-area"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder={isAr ? "مثال: المنصور" : "e.g. Mansour"}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="qc-price">{isAr ? "المبلغ الكلي مع التوصيل (د.ع) *" : "Total Price (IQD) *"}</Label>
                <Input
                  id="qc-price"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={totalPrice}
                  onChange={(e) => setTotalPrice(e.target.value)}
                  placeholder="25000"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="qc-notes">{isAr ? "ملاحظة (اختياري)" : "Note (optional)"}</Label>
                <Input
                  id="qc-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isAr ? "تفاصيل إضافية" : "Extra notes"}
                />
              </div>

              <div className="flex gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setStep("scan")}>
                  {isAr ? "رجوع" : "Back"}
                </Button>
                <Button
                  type="button"
                  className="flex-1 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                  disabled={busy}
                  onClick={() => void submitQuickCreate()}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {isAr ? "استلام وإضافة لعهدتي" : "Pick Up & Add to Custody"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <OrderQRScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScannedOrder={(code) => {
          void processCode(String(code ?? ""));
        }}
      />
    </>
  );
}
