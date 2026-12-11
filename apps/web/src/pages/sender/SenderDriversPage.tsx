import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Loader2, MapPin, PackageCheck, Phone, RefreshCw, Search, Star, Truck } from "lucide-react";

import { getCities, type City } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { fetchAvailableDriversApi, type AvailableDriver } from "@/features/drivers/api";

function vehicleTypeLabel(type: string, isAr: boolean): string {
  switch (type) {
    case "motorcycle":
      return isAr ? "دراجة نارية" : "Motorcycle";
    case "van":
      return isAr ? "فان / شاحنة صغيرة" : "Van";
    case "car":
    default:
      return isAr ? "سيارة" : "Car";
  }
}

export function SenderDriversPage() {
  const { i18n } = useTranslation();
  const isAr = i18n.language?.toLowerCase().startsWith("ar");
  const navigate = useNavigate();

  const [cities, setCities] = useState<City[]>([]);
  const [cityFilter, setCityFilter] = useState("");
  const [search, setSearch] = useState("");
  const [onlineOnly, setOnlineOnly] = useState(false);

  useEffect(() => {
    void getCities().then(setCities).catch(() => setCities([]));
  }, []);

  const driversQuery = useQuery({
    queryKey: ["available-drivers", cityFilter],
    queryFn: () => fetchAvailableDriversApi(cityFilter || undefined),
    staleTime: 30_000,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (driversQuery.data ?? []).filter((d) => {
      if (onlineOnly && !d.isOnline) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.vehicle.model.toLowerCase().includes(q) ||
        d.vehicle.plate.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q)
      );
    });
  }, [driversQuery.data, onlineOnly, search]);

  function selectDriver(driver: AvailableDriver) {
    const params = new URLSearchParams();
    params.set("driverId", driver.id);
    if (cityFilter) params.set("city", cityFilter);
    navigate(`/dashboard/sender/create?${params.toString()}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {isAr ? "اختيار السائق" : "Choose a Driver"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isAr
              ? "تصفّح السائقين المعتمدين واختر السائق المناسب لإسناد شحنتك الجديدة له مباشرة."
              : "Browse verified drivers and assign your new shipment directly to a preferred courier."}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void driversQuery.refetch()}
          disabled={driversQuery.isFetching}
          className="gap-1.5"
        >
          <RefreshCw className={`h-4 w-4 ${driversQuery.isFetching ? "animate-spin" : ""}`} />
          {isAr ? "تحديث" : "Refresh"}
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="ps-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isAr ? "ابحث بالاسم أو رقم اللوحة أو المركبة..." : "Search by name, plate, or vehicle..."}
            />
          </div>

          <NativeSelect value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}>
            <option value="">{isAr ? "جميع المحافظات" : "All cities"}</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>

          <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={onlineOnly}
              onChange={(e) => setOnlineOnly(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>{isAr ? "المتصلون والمتاحون الآن فقط" : "Online & available now only"}</span>
          </label>
        </CardContent>
      </Card>

      {/* States */}
      {driversQuery.isLoading ? (
        <div className="flex min-h-[200px] items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>{isAr ? "جاري تحميل السائقين..." : "Loading drivers..."}</span>
        </div>
      ) : driversQuery.isError ? (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
            <p className="text-sm font-medium text-destructive">
              {isAr ? "تعذر تحميل قائمة السائقين، حاول مرة أخرى." : "Failed to load drivers. Please try again."}
            </p>
            <Button variant="outline" size="sm" onClick={() => void driversQuery.refetch()}>
              {isAr ? "إعادة المحاولة" : "Retry"}
            </Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <Truck className="h-10 w-10 text-muted-foreground/60" />
            <p className="font-medium text-foreground">
              {isAr ? "لا يوجد سائقون مطابقون حالياً" : "No matching drivers found"}
            </p>
            <p className="max-w-md text-xs text-muted-foreground">
              {isAr
                ? "يمكنك إنشاء الشحنة الآن وسيقوم النظام بتعيين أقرب سائق متاح تلقائياً."
                : "You can still create your shipment and the system will auto-assign the nearest available driver."}
            </p>
            <Button onClick={() => navigate("/dashboard/sender/create")}>
              {isAr ? "إنشاء طلب (اختيار تلقائي)" : "Create Order (Auto-Assign)"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((driver) => {
            const initials = driver.name
              .split(/\s+/)
              .map((w) => w[0])
              .join("")
              .slice(0, 2)
              .toUpperCase();
            return (
              <Card key={driver.id} className="flex flex-col justify-between transition-shadow hover:shadow-md">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-primary">
                        {driver.avatarUrl ? (
                          <img
                            src={driver.avatarUrl}
                            alt={driver.name}
                            className="h-11 w-11 rounded-full object-cover"
                          />
                        ) : (
                          initials
                        )}
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="truncate text-base">{driver.name}</CardTitle>
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          <span className="font-semibold text-foreground">
                            {driver.rating.average > 0 ? driver.rating.average.toFixed(1) : "5.0"}
                          </span>
                          <span>({driver.rating.count})</span>
                          <span>·</span>
                          <PackageCheck className="h-3.5 w-3.5 text-emerald-600" />
                          <span>
                            {driver.completedCount} {isAr ? "توصيلة" : "trips"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <Badge variant={driver.isOnline ? "default" : "secondary"} className="shrink-0 text-[11px]">
                      {driver.isOnline ? (isAr ? "متاح الآن" : "Online") : isAr ? "غير متصل" : "Offline"}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-2 pb-3 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <Truck className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="font-medium text-foreground">
                      {vehicleTypeLabel(driver.vehicle.type, isAr)}
                      {driver.vehicle.model ? ` · ${driver.vehicle.model}` : ""}
                      {driver.vehicle.color ? ` (${driver.vehicle.color})` : ""}
                    </span>
                  </div>
                  {driver.vehicle.plate ? (
                    <div className="text-[11px]">
                      {isAr ? "رقم اللوحة:" : "Plate:"}{" "}
                      <span className="font-mono font-semibold text-foreground">{driver.vehicle.plate}</span>
                    </div>
                  ) : null}
                  {driver.serviceCities.length > 0 ? (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{driver.serviceCities.join("، ")}</span>
                    </div>
                  ) : null}
                  {driver.phone ? (
                    <div className="flex items-center gap-1.5" dir="ltr">
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      <span>{driver.phone}</span>
                    </div>
                  ) : null}
                </CardContent>

                <CardFooter className="pt-2">
                  <Button className="w-full gap-1.5" size="sm" onClick={() => selectDriver(driver)}>
                    <CheckCircle2 className="h-4 w-4" />
                    {isAr ? "اختر هذا السائق لطلب جديد" : "Select Driver for New Order"}
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
