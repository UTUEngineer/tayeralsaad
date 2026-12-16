import { Banknote, Camera, ChevronDown, ChevronUp, Loader2, MapPin, QrCode, Truck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { getCities, type City } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { fetchAvailableDriversApi, type AvailableDriver } from "@/features/drivers/api";
import { cityCenter } from "@/features/orders/cityCenters";
import { OrderQRScannerModal } from "@/features/orders/components";
import LocationPicker, { type LatLng } from "@/features/orders/components/LocationPicker";
import type { CreateShipmentInput } from "@/features/orders/createSchemas";
import { useCreateOrderMutation } from "@/features/orders/hooks";
import { formatAppCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props = {
  onSuccess?: () => void;
  onClose?: () => void;
  variant?: "modal" | "page";
};

const FALLBACK_CITIES: City[] = [
  { id: "baghdad", name: "بغداد", country: "IQ" },
  { id: "basra", name: "البصرة", country: "IQ" },
  { id: "erbil", name: "أربيل", country: "IQ" },
  { id: "mosul", name: "الموصل", country: "IQ" },
  { id: "najaf", name: "النجف", country: "IQ" },
  { id: "karbala", name: "كربلاء", country: "IQ" },
  { id: "sulaymaniyah", name: "السليمانية", country: "IQ" },
  { id: "kirkuk", name: "كركوك", country: "IQ" },
];

export function CreateOrderForm({ onSuccess, onClose, variant = "page" }: Props) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language.toLowerCase().startsWith("ar");
  const createMutation = useCreateOrderMutation();

  const [searchParams] = useSearchParams();
  const [cities, setCities] = useState<City[]>(FALLBACK_CITIES);
  const [availableDrivers, setAvailableDrivers] = useState<AvailableDriver[]>([]);

  // 1. Pre-printed sticker (Scan-to-Bind)
  const [labelCode, setLabelCode] = useState<string>(() => (searchParams.get("label") ?? "").trim().toUpperCase());
  const [scannerOpen, setScannerOpen] = useState(false);

  // 2. Receiver phone & optional name
  const [receiverPhone, setReceiverPhone] = useState("");
  const [receiverName, setReceiverName] = useState("");

  // 3. City & Dropoff address
  const [dropCity, setDropCity] = useState("baghdad");
  const [dropArea, setDropArea] = useState("");
  const [dropStreet, setDropStreet] = useState("");

  // 4. Total price with delivery (IQD)
  const [customPrice, setCustomPrice] = useState("");

  // 5. Driver selection (specific or open)
  const [selectedDriverId, setSelectedDriverId] = useState<string>(() => searchParams.get("driverId") ?? "");

  // Optional advanced / pickup & map details (collapsed by default for 1-screen speed)
  const [showMore, setShowMore] = useState(false);
  const [pickupCity, setPickupCity] = useState("baghdad");
  const [pickupArea, setPickupArea] = useState("");
  const [notes, setNotes] = useState("");
  const [pickupPin, setPickupPin] = useState<LatLng>(() => cityCenter("baghdad"));
  const [dropPin, setDropPin] = useState<LatLng>(() => cityCenter("baghdad"));

  useEffect(() => {
    let alive = true;
    getCities()
      .then((list) => {
        if (alive && list.length > 0) setCities(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    fetchAvailableDriversApi(pickupCity || undefined)
      .then((list) => {
        if (alive) setAvailableDrivers(list);
      })
      .catch(() => {
        if (alive) setAvailableDrivers([]);
      });
    return () => {
      alive = false;
    };
  }, [pickupCity]);

  useEffect(() => {
    setDropPin(cityCenter(dropCity));
  }, [dropCity]);

  useEffect(() => {
    setPickupPin(cityCenter(pickupCity));
  }, [pickupCity]);

  const parsedPrice = useMemo(() => {
    const trimmed = customPrice.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }, [customPrice]);

  function blockReason(): string | null {
    const cleanCode = labelCode.trim().toUpperCase();
    if (cleanCode && !/^[A-Z0-9-]{4,40}$/.test(cleanCode)) {
      return isAr ? "رقم الستيكر غير صالح (حروف وأرقام وشرطة فقط)" : "Invalid sticker code format.";
    }
    if (receiverPhone.trim().length < 5) {
      return isAr ? "أدخل رقم هاتف المستلم" : "Enter receiver phone number.";
    }
    if (!dropArea.trim()) {
      return isAr ? "أدخل المنطقة / العنوان" : "Enter delivery area / address.";
    }
    if (parsedPrice === null) {
      return isAr ? "أدخل المبلغ الكلي مع التوصيل (د.ع)" : "Enter total price with delivery (IQD).";
    }
    return null;
  }

  const reason = blockReason();
  const canSubmit = reason === null && !createMutation.isPending;

  async function handleSubmit() {
    const blocked = blockReason();
    if (blocked) {
      toast.error(blocked);
      return;
    }
    if (parsedPrice === null) return;

    const cleanCode = labelCode.trim().toUpperCase();
    const effPickupCity = (pickupCity || dropCity || "baghdad").trim().toLowerCase();
    const effDropCity = (dropCity || "baghdad").trim().toLowerCase();
    const effPickupArea = pickupArea.trim() || (isAr ? "عنوان التاجر" : "Merchant pickup");

    const payload: CreateShipmentInput = {
      pickup: {
        city: effPickupCity,
        area: effPickupArea,
        location: pickupPin,
      },
      dropoff: {
        city: effDropCity,
        area: dropArea.trim(),
        ...(dropStreet.trim() ? { street: dropStreet.trim() } : {}),
        location: dropPin,
      },
      package: {
        type: "small",
        weightTier: "medium",
        ...(notes.trim() ? { description: notes.trim() } : {}),
        declaredValue: parsedPrice,
      },
      service: "standard",
      customPrice: parsedPrice,
      receiver: {
        name: receiverName.trim() || receiverPhone.trim(),
        phone: receiverPhone.trim(),
      },
      paymentMethod: "cash_on_delivery",
      ...(selectedDriverId ? { driverId: selectedDriverId } : {}),
      ...(cleanCode ? { labelCode: cleanCode } : {}),
    };

    try {
      await createMutation.mutateAsync(payload);
      toast.success(
        cleanCode
          ? isAr
            ? `تم إنشاء الطلب وربطه بالستيكر ${cleanCode} بنجاح!`
            : `Order created and bound to sticker ${cleanCode}!`
          : t("orders.create.success"),
      );
      setLabelCode("");
      setReceiverPhone("");
      setReceiverName("");
      setDropArea("");
      setDropStreet("");
      setCustomPrice("");
      setNotes("");
      onSuccess?.();
      onClose?.();
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("orders.create.submitFailed");
      toast.error(msg || t("orders.create.submitFailed"));
    }
  }

  return (
    <div className={cn("space-y-5", variant === "page" && "max-w-2xl")}>
      {/* 1. Scan-to-Bind Pre-Printed Sticker */}
      <section className="rounded-xl border-2 border-primary/25 bg-primary/5 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-primary" />
            <div>
              <h2 className="text-sm font-bold">
                {isAr ? "1. مسح الستيكر الجاهز الملزوق على الطرد" : "1. Scan Pre-Printed Sticker"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {isAr
                  ? "امسح رمز QR/Barcode المطبوع على الستيكر لربطه مباشرةً بالطلب، أو اكتبه يدوياً."
                  : "Scan the pre-printed sticker QR/Barcode to bind it directly, or type it manually."}
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            className="gap-1.5 bg-primary text-white hover:bg-primary/90"
            onClick={() => setScannerOpen(true)}
          >
            <Camera className="h-4 w-4" />
            {isAr ? "فتح الكاميرا للمسح" : "Open Camera Scanner"}
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Input
            dir="ltr"
            value={labelCode}
            onChange={(e) => setLabelCode(e.target.value.toUpperCase())}
            placeholder="TSL-XXXX (اختياري أو بالمسح)"
            className="font-mono font-semibold bg-background"
          />
          {labelCode ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setLabelCode("")}>
              {isAr ? "مسح" : "Clear"}
            </Button>
          ) : null}
        </div>
      </section>

      {/* 2. Receiver Phone & Name */}
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="receiverPhone" className="font-semibold">
            {isAr ? "2. رقم هاتف المستلم *" : "2. Receiver Phone *"}
          </Label>
          <Input
            id="receiverPhone"
            dir="ltr"
            inputMode="tel"
            placeholder="077XXXXXXXX"
            value={receiverPhone}
            onChange={(e) => setReceiverPhone(e.target.value)}
            className="h-11"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="receiverName">
            {isAr ? "اسم المستلم (اختياري)" : "Receiver Name (optional)"}
          </Label>
          <Input
            id="receiverName"
            placeholder={isAr ? "مثال: أحمد علي" : "e.g. Ahmed Ali"}
            value={receiverName}
            onChange={(e) => setReceiverName(e.target.value)}
            className="h-11"
          />
        </div>
      </section>

      {/* 3. City & Area / Address */}
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="dropCity" className="font-semibold">
            {isAr ? "3. المحافظة *" : "3. Province / City *"}
          </Label>
          <NativeSelect
            id="dropCity"
            value={dropCity}
            onChange={(e) => {
              setDropCity(e.target.value);
              if (!showMore) setPickupCity(e.target.value);
            }}
          >
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dropArea" className="font-semibold">
            {isAr ? "المنطقة / العنوان *" : "Area / Address *"}
          </Label>
          <Input
            id="dropArea"
            placeholder={isAr ? "مثال: المنصور - شارع 14 رمضان" : "e.g. Mansour - 14 Ramadan St"}
            value={dropArea}
            onChange={(e) => setDropArea(e.target.value)}
            className="h-11"
          />
        </div>
      </section>

      {/* 4. Total Price with Delivery */}
      <section className="rounded-xl border border-primary/20 bg-card p-4 space-y-2">
        <Label htmlFor="customPrice" className="flex items-center gap-1.5 text-sm font-bold">
          <Banknote className="h-4 w-4 text-primary" />
          {isAr ? "4. المبلغ الكلي مع التوصيل (د.ع) *" : "4. Total Price with Delivery (IQD) *"}
        </Label>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            id="customPrice"
            type="number"
            inputMode="numeric"
            min={0}
            step={500}
            placeholder={isAr ? "مثال: 25000" : "e.g. 25000"}
            value={customPrice}
            onChange={(e) => setCustomPrice(e.target.value)}
            className="h-12 max-w-xs text-lg font-bold"
          />
          {parsedPrice !== null ? (
            <span className="text-lg font-bold text-primary">
              {formatAppCurrency(parsedPrice, i18n.language)}
            </span>
          ) : null}
        </div>
      </section>

      {/* 5. Select Driver or Leave Open */}
      <section className="space-y-1.5">
        <Label htmlFor="selectedDriverId" className="flex items-center gap-1.5 font-semibold">
          <Truck className="h-4 w-4 text-primary" />
          {isAr ? "5. اختيار السائق (أو اتركه عاماً لأقرب سائق)" : "5. Select Driver (or leave open)"}
        </Label>
        <NativeSelect
          id="selectedDriverId"
          value={selectedDriverId}
          onChange={(e) => setSelectedDriverId(e.target.value)}
        >
          <option value="">
            {isAr ? "تلقائي — طلب عام متاح لأقرب سائق" : "Automatic — open to nearest available driver"}
          </option>
          {availableDrivers.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} {d.isOnline ? (isAr ? "(متصل الآن)" : "(Online)") : ""}
              {d.vehicle?.plate ? ` · ${d.vehicle.plate}` : ""}
            </option>
          ))}
        </NativeSelect>
      </section>

      {/* Optional extra details (notes, street, pickup location & map) */}
      <div className="rounded-lg border bg-muted/20 p-3">
        <button
          type="button"
          className="flex w-full items-center justify-between text-xs font-medium text-muted-foreground"
          onClick={() => setShowMore((v) => !v)}
        >
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" />
            {isAr ? "تفاصيل إضافية (ملاحظات / نقطة استلام / الخريطة)" : "Optional details (notes / pickup / map)"}
          </span>
          {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showMore ? (
          <div className="mt-3 space-y-3 border-t pt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="dropStreet" className="text-xs">
                  {isAr ? "أقرب نقطة دالة / الشارع" : "Landmark / Street"}
                </Label>
                <Input
                  id="dropStreet"
                  value={dropStreet}
                  onChange={(e) => setDropStreet(e.target.value)}
                  placeholder={isAr ? "مثال: قرب مول المنصور" : "Near landmark"}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pickupArea" className="text-xs">
                  {isAr ? "منطقة الاستلام (عنوان التاجر)" : "Pickup Area (Merchant)"}
                </Label>
                <Input
                  id="pickupArea"
                  value={pickupArea}
                  onChange={(e) => setPickupArea(e.target.value)}
                  placeholder={isAr ? "مثال: الكرادة" : "e.g. Karrada"}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="orderNotes" className="text-xs">
                {isAr ? "ملاحظات الطلب / محتوى الطرد" : "Order notes / description"}
              </Label>
              <Input
                id="orderNotes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={isAr ? "مثال: قابل للكسر، الاتصال قبل الوصول" : "Fragile, call before arrival"}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">
                {isAr ? "تحديد موقع التسليم على الخريطة (اختياري)" : "Dropoff Map Pin (optional)"}
              </Label>
              <LocationPicker
                ariaLabel={isAr ? "تحديد موقع التسليم على الخريطة" : "Dropoff Map Pin"}
                value={dropPin}
                onChange={setDropPin}
                markerColor="#10b981"
                center={cityCenter(dropCity)}
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Submit */}
      <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
        {onClose ? (
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
        ) : null}
        <Button
          type="button"
          size="lg"
          className="min-h-12 w-full sm:w-auto px-8 bg-primary text-white hover:bg-primary/90 font-bold"
          disabled={!canSubmit}
          onClick={() => void handleSubmit()}
        >
          {createMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin me-2" />
              {isAr ? "جاري الحفظ..." : "Saving..."}
            </>
          ) : isAr ? (
            "حفظ وإنشاء الشحنة"
          ) : (
            "Create Shipment"
          )}
        </Button>
      </div>

      <OrderQRScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onScannedOrder={(code) => {
          const clean = String(code ?? "").trim().toUpperCase();
          setLabelCode(clean);
          toast.success(isAr ? `تم التقاط الستيكر: ${clean}` : `Sticker captured: ${clean}`);
        }}
      />
    </div>
  );
}
