import { BadgeCheck, FileUp, Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DRIVER_DOC_SLOTS, type DriverDocField } from "@/features/drivers/api";
import { useDriverDocumentsQuery, useSubmitDriverDocumentsMutation } from "@/features/drivers/hooks";
import type { DriverDocumentDTO } from "@/features/drivers/schemas";
import { cn } from "@/lib/utils";

function statusBadge(d: DriverDocumentDTO) {
  switch (d.status) {
    case "verified":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "pending":
      return "border-amber-200 bg-amber-50 text-amber-900";
    case "expired":
    case "rejected":
      return "border-red-200 bg-red-50 text-red-800";
    default:
      return "border-slate-200 bg-slate-100 text-slate-700";
  }
}

export function DriverVehiclePage() {
  const { t } = useTranslation();
  const docsQuery = useDriverDocumentsQuery();
  const submit = useSubmitDriverDocumentsMutation();
  const [files, setFiles] = useState<Partial<Record<DriverDocField, File>>>({});
  const documents = docsQuery.data?.documents ?? [];
  const hasFiles = Object.values(files).some(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("driver.vehicle.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("driver.vehicle.subtitle")}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {documents.map((d) => (
          <Card key={d.id} className="shadow-sm">
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="text-base">{t(`driver.dashboard.documents.${d.id}`, { defaultValue: d.label })}</CardTitle>
                <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", statusBadge(d))}>
                  {t(`driver.vehicle.docStatus.${d.status}`)}
                </span>
              </div>
              {d.url ? (
                <CardDescription>
                  <a href={d.url} target="_blank" rel="noreferrer" className="underline">
                    {t("driver.vehicle.viewFile")}
                  </a>
                </CardDescription>
              ) : null}
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card className="shadow-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileUp className="h-4 w-4 text-primary" />
            {t("driver.vehicle.uploadTitle")}
          </CardTitle>
          <CardDescription>{t("driver.vehicle.uploadHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!hasFiles) return;
              submit.mutate(files, {
                onSuccess: () => {
                  setFiles({});
                  e.currentTarget.reset();
                  toast.success(t("toasts.documentsSubmitted"));
                },
                onError: () => toast.error(t("toasts.documentsSubmitFailed")),
              });
            }}
            className="space-y-4"
          >
            {DRIVER_DOC_SLOTS.map((slot) => (
              <div key={slot.field}>
                <Label htmlFor={slot.field}>{t(`driver.dashboard.documents.${slot.id}`, { defaultValue: slot.label })}</Label>
                <Input
                  id={slot.field}
                  type="file"
                  accept="image/*,application/pdf"
                  className="mt-1.5 min-h-11"
                  onChange={(ev) => {
                    const file = ev.target.files?.[0];
                    setFiles((prev) => ({ ...prev, [slot.field]: file }));
                  }}
                />
              </div>
            ))}
            <Button type="submit" className="min-h-12 bg-[#2563eb] hover:bg-[#2563eb]/90" disabled={submit.isPending || !hasFiles}>
              {submit.isPending ? <Loader2 className="animate-spin" /> : null}
              {t("driver.vehicle.submit")}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="border-dashed shadow-sm">
        <CardContent className="flex items-center gap-3 py-6 text-sm text-muted-foreground">
          <BadgeCheck className="h-8 w-8 shrink-0 text-[#2563eb]" />
          {t("driver.vehicle.verifiedPerks")}
        </CardContent>
      </Card>
    </div>
  );
}
