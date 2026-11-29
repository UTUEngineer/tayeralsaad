import React, { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Printer, FileText, QrCode } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { QRCodeOrderData } from "./OrderQRCode";

export type PrintLabelTemplate = "waybill" | "sticker";

interface OrderPrintLabelModalProps {
  order: QRCodeOrderData;
  qrPayload: string;
  trackingUrl?: string;
  defaultTemplate?: PrintLabelTemplate;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Inline SVG brand mark so it renders identically in preview and print popups. */
function BrandMarkSvg({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <circle cx="32" cy="32" r="29" stroke="#111" strokeWidth="3.5" />
      <path
        d="M14 38C20 26 30 20 46 18C41 25 38 30 37 36C31 34 25 36 18 44C16 42 15 40 14 38Z"
        fill="#111"
      />
      <path d="M22 46C29 41 37 39 50 40C42 46 33 50 22 46Z" fill="#111" />
    </svg>
  );
}

function ScanBadgeIconSvg() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <rect x="7" y="7" width="4" height="4" rx="0.5" />
      <rect x="13" y="7" width="4" height="4" rx="0.5" />
      <rect x="7" y="13" width="4" height="4" rx="0.5" />
      <path d="M13 13h4v4h-4z" />
    </svg>
  );
}

function StoreIconSvg() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
      <path d="M2 7h20" />
    </svg>
  );
}

function PinIconSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
    </svg>
  );
}

export const OrderPrintLabelModal: React.FC<OrderPrintLabelModalProps> = ({
  order,
  qrPayload,
  trackingUrl,
  defaultTemplate = "waybill",
  open,
  onOpenChange,
}) => {
  const [template, setTemplate] = useState<PrintLabelTemplate>(defaultTemplate);
  const printRef = useRef<HTMLDivElement>(null);

  const code = (order.trackingCode || order.id || "000000").toUpperCase();
  const customerUrl = trackingUrl || `${window.location.origin}/track/${encodeURIComponent(code)}`;
  const senderName = order.sender?.name?.trim() || "طير السعد";
  const cityName = order.city?.name?.trim() || "بغداد";
  const areaName = order.area?.trim() || order.dropAddress?.trim() || "—";
  const receiverName = order.receiverName?.trim() || "الزبون";
  const notesText = order.notes?.trim() || "";
  const formattedPrice =
    typeof order.price === "number" && order.price > 0
      ? `${order.price.toLocaleString("ar-IQ")} د.ع`
      : null;

  const handlePrint = () => {
    if (!printRef.current) return;
    const printHtml = printRef.current.innerHTML;
    const pageSize = template === "waybill" ? "100mm 100mm" : "80mm 80mm";
    const printWindow = window.open("", "_blank", "width=760,height=820");

    if (!printWindow) {
      window.print();
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
        <head>
          <title>ملصق شحنة #${code}</title>
          <meta charset="utf-8" />
          <style>
            @page {
              size: ${pageSize};
              margin: 2mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            html, body {
              margin: 0;
              padding: 0;
              background: #fff;
              color: #111;
              font-family: 'Segoe UI', Tahoma, Arial, system-ui, sans-serif;
              direction: rtl;
            }
            .print-host {
              display: flex;
              justify-content: center;
              align-items: flex-start;
              padding: 4px;
            }
            /* Waybill (Al-Waseet style) */
            .ts-waybill {
              width: 96mm;
              min-height: 94mm;
              background: #fff;
              color: #111;
              border: 1.5px solid #222;
              border-radius: 6px;
              padding: 10px 12px 8px;
              display: flex;
              flex-direction: column;
              justify-content: space-between;
              gap: 6px;
            }
            .ts-wb-top {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              gap: 8px;
            }
            .ts-wb-brand {
              display: flex;
              flex-direction: column;
              align-items: flex-start;
              gap: 4px;
            }
            .ts-wb-brand-row {
              display: flex;
              align-items: center;
              gap: 6px;
            }
            .ts-wb-company {
              font-size: 14px;
              font-weight: 800;
              line-height: 1.15;
            }
            .ts-wb-tagline {
              font-size: 11px;
              font-weight: 600;
              color: #333;
            }
            .ts-wb-no {
              font-size: 15px;
              font-weight: 900;
              letter-spacing: 0.4px;
              margin-top: 2px;
              direction: ltr;
              unicode-bidi: isolate;
            }
            .ts-wb-customer-box {
              display: flex;
              align-items: flex-start;
              gap: 6px;
            }
            .ts-wb-customer-text {
              text-align: right;
              font-size: 9px;
              line-height: 1.45;
              color: #222;
            }
            .ts-wb-customer-title {
              font-size: 12px;
              font-weight: 800;
              margin-bottom: 2px;
            }
            .ts-wb-mid {
              display: grid;
              grid-template-columns: 1.15fr 1fr;
              gap: 10px;
              align-items: start;
              margin-top: 2px;
            }
            .ts-wb-policy {
              list-style: none;
              padding: 0;
              margin: 0;
              font-size: 9.5px;
              line-height: 1.5;
              color: #222;
            }
            .ts-wb-policy li {
              position: relative;
              padding-right: 10px;
              margin-bottom: 3px;
            }
            .ts-wb-policy li::before {
              content: "■";
              position: absolute;
              right: 0;
              top: 0;
              font-size: 7px;
            }
            .ts-wb-notes {
              margin-top: 8px;
              font-size: 10px;
              border-top: 1px dashed #999;
              padding-top: 4px;
            }
            .ts-wb-info {
              display: flex;
              flex-direction: column;
              gap: 5px;
            }
            .ts-wb-pill {
              background: #3b3f46;
              color: #fff;
              font-size: 11px;
              font-weight: 700;
              padding: 3px 10px;
              border-radius: 5px;
              text-align: center;
              display: inline-block;
              align-self: flex-start;
            }
            .ts-wb-field {
              font-size: 10.5px;
              line-height: 1.35;
              border-bottom: 1px dotted #ccc;
              padding-bottom: 2px;
            }
            .ts-wb-field-label {
              font-weight: 700;
              color: #333;
            }
            .ts-wb-field-val {
              font-weight: 600;
              color: #000;
              margin-right: 4px;
            }
            .ts-wb-bottom {
              display: flex;
              justify-content: flex-end;
              align-items: center;
              gap: 8px;
              margin-top: 2px;
            }
            .ts-wb-merchant-text {
              text-align: right;
              font-size: 9.5px;
              line-height: 1.4;
              max-width: 115px;
            }
            .ts-wb-merchant-title {
              font-size: 12px;
              font-weight: 800;
              margin-bottom: 2px;
            }
            .ts-wb-footer {
              text-align: center;
              font-size: 11px;
              font-weight: 800;
              letter-spacing: 0.8px;
              border-top: 1px solid #ddd;
              padding-top: 4px;
              direction: ltr;
            }

            /* Compact Sticker (HOB style) */
            .ts-sticker {
              width: 76mm;
              background: #fff;
              color: #000;
              border: 1.5px solid #111;
              border-radius: 8px;
              padding: 10px 10px 10px;
              display: flex;
              flex-direction: column;
              align-items: center;
              gap: 10px;
            }
            .ts-st-brand {
              display: flex;
              align-items: center;
              gap: 8px;
            }
            .ts-st-brand-name {
              font-size: 20px;
              font-weight: 900;
              letter-spacing: -0.3px;
            }
            .ts-st-banner {
              width: 100%;
              background: #000;
              color: #fff;
              border-radius: 999px;
              padding: 6px 14px;
              display: flex;
              align-items: center;
              justify-content: center;
              gap: 10px;
              font-size: 13px;
              font-weight: 800;
            }
            .ts-st-banner-sep {
              width: 1.5px;
              height: 15px;
              background: rgba(255,255,255,0.6);
            }
            .ts-st-qr-frame {
              position: relative;
              padding: 12px;
              display: inline-flex;
              align-items: center;
              justify-content: center;
            }
            .ts-corner {
              position: absolute;
              width: 18px;
              height: 18px;
              border-color: #000;
              border-style: solid;
              border-width: 0;
            }
            .ts-corner-tl { top: 0; left: 0; border-top-width: 4px; border-left-width: 4px; border-top-left-radius: 8px; }
            .ts-corner-tr { top: 0; right: 0; border-top-width: 4px; border-right-width: 4px; border-top-right-radius: 8px; }
            .ts-corner-bl { bottom: 0; left: 0; border-bottom-width: 4px; border-left-width: 4px; border-bottom-left-radius: 8px; }
            .ts-corner-br { bottom: 0; right: 0; border-bottom-width: 4px; border-right-width: 4px; border-bottom-right-radius: 8px; }
            .ts-st-footer {
              width: 100%;
              background: #000;
              color: #fff;
              border-radius: 999px;
              padding: 5px 8px;
              display: flex;
              align-items: center;
              justify-content: space-between;
              gap: 6px;
              direction: ltr;
            }
            .ts-st-store {
              display: flex;
              align-items: center;
              gap: 4px;
              font-size: 11px;
              font-weight: 700;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
              max-width: 34%;
            }
            .ts-st-loc-wrap {
              display: flex;
              align-items: center;
              gap: 4px;
              flex: 1;
              min-width: 0;
            }
            .ts-st-white-pill {
              background: #fff;
              color: #000;
              border-radius: 999px;
              padding: 2px 8px;
              font-size: 10.5px;
              font-weight: 800;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
              text-align: center;
            }
            .ts-st-code-pill {
              background: #fff;
              color: #000;
              border-radius: 999px;
              padding: 2px 9px;
              font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
              font-size: 11.5px;
              font-weight: 900;
              white-space: nowrap;
            }
          </style>
        </head>
        <body>
          <div class="print-host">${printHtml}</div>
          <script>
            window.onload = function () {
              setTimeout(function () {
                window.print();
                window.close();
              }, 200);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl max-h-[92vh] overflow-y-auto">
        <DialogHeader dir="rtl">
          <DialogTitle className="text-lg font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Printer className="w-5 h-5 text-primary" />
            معاينة وطباعة ملصق الشحنة (Thermal Label)
          </DialogTitle>
        </DialogHeader>

        {/* Template selector: Waybill (Image 1) vs Compact Scan Sticker (Image 2) */}
        <div className="grid grid-cols-2 gap-2" dir="rtl">
          <Button
            type="button"
            variant={template === "waybill" ? "default" : "outline"}
            size="sm"
            onClick={() => setTemplate("waybill")}
            className="gap-1.5 text-xs"
          >
            <FileText className="w-3.5 h-3.5" />
            ملصق الشحن الكامل (Waybill)
          </Button>
          <Button
            type="button"
            variant={template === "sticker" ? "default" : "outline"}
            size="sm"
            onClick={() => setTemplate("sticker")}
            className="gap-1.5 text-xs"
          >
            <QrCode className="w-3.5 h-3.5" />
            ملصق المسح السريع (QR Sticker)
          </Button>
        </div>

        {/* Printable Label Preview */}
        <div className="py-2 flex justify-center overflow-x-auto" dir="rtl">
          <div ref={printRef}>
            {template === "waybill" ? (
              <div
                className="ts-waybill w-[365px] bg-white text-black border-2 border-neutral-800 rounded-md p-3.5 flex flex-col justify-between gap-2.5 shadow-md"
                style={{ fontFamily: "'Segoe UI', Tahoma, Arial, system-ui, sans-serif" }}
              >
                {/* Top Row: Company + No (Right) | Customer QR + Instructions (Left) */}
                <div className="ts-wb-top flex justify-between items-start gap-2">
                  <div className="ts-wb-brand flex flex-col items-start gap-1">
                    <div className="ts-wb-brand-row flex items-center gap-1.5">
                      <BrandMarkSvg size={32} />
                      <div>
                        <div className="ts-wb-company text-sm font-extrabold leading-tight">شركة طير السعد</div>
                        <div className="ts-wb-tagline text-[11px] font-semibold text-neutral-700">نقل أسرع</div>
                      </div>
                    </div>
                    <div className="ts-wb-no text-sm font-black tracking-wide mt-0.5" dir="ltr">
                      <span className="text-[11px] font-semibold mr-1">No</span>
                      {code}
                    </div>
                  </div>

                  <div className="ts-wb-customer-box flex items-start gap-2">
                    <div className="ts-wb-customer-text text-right text-[9.5px] leading-snug text-neutral-800">
                      <div className="ts-wb-customer-title text-xs font-extrabold text-black mb-0.5">للزبون</div>
                      <div className="font-bold">قيم المندوب:</div>
                      <div>• قم بفتح كاميرا الهاتف</div>
                      <div>• قم بمسح QR</div>
                      <div>• يرجى ادخال التقييم</div>
                    </div>
                    <div className="p-0.5 bg-white border border-neutral-200 rounded">
                      <QRCodeSVG value={customerUrl} size={62} level="M" marginSize={1} />
                    </div>
                  </div>
                </div>

                {/* Middle Grid: Policy + Notes (Right) | Shipping Info (Left) */}
                <div className="ts-wb-mid grid grid-cols-[1.12fr_1fr] gap-3 items-start pt-1">
                  <div>
                    <ul className="ts-wb-policy space-y-1 text-[9.5px] leading-relaxed text-neutral-800 list-none p-0 m-0">
                      <li className="pr-2.5 relative">
                        <span className="absolute right-0 top-0 text-[7px]">■</span>
                        المبلغ شامل التوصيل
                      </li>
                      <li className="pr-2.5 relative">
                        <span className="absolute right-0 top-0 text-[7px]">■</span>
                        الشركة غير مسؤولة عن اعطاء اجور اضافية لمندوب التوصيل
                      </li>
                      <li className="pr-2.5 relative">
                        <span className="absolute right-0 top-0 text-[7px]">■</span>
                        الشركة طرف ناقل فقط وغير مسؤولة عن محتويات او جودته
                      </li>
                    </ul>
                    <div className="ts-wb-notes mt-2.5 pt-1.5 border-t border-dashed border-neutral-400 text-[10px]">
                      <span className="font-bold">الملاحظات: </span>
                      <span>{notesText || "—"}</span>
                    </div>
                  </div>

                  <div className="ts-wb-info flex flex-col gap-1.5">
                    <div className="ts-wb-pill bg-neutral-700 text-white text-[11px] font-bold px-2.5 py-0.5 rounded text-center self-start">
                      معلومات الشحن
                    </div>
                    <div className="ts-wb-field text-[10.5px] border-b border-dotted border-neutral-300 pb-0.5">
                      <span className="ts-wb-field-label font-bold text-neutral-700">اسم التاجر:</span>
                      <span className="ts-wb-field-val font-semibold text-black mr-1">{senderName}</span>
                    </div>
                    <div className="ts-wb-field text-[10.5px] border-b border-dotted border-neutral-300 pb-0.5">
                      <span className="ts-wb-field-label font-bold text-neutral-700">اسم الزبون:</span>
                      <span className="ts-wb-field-val font-semibold text-black mr-1">{receiverName}</span>
                    </div>
                    <div className="ts-wb-field text-[10.5px] border-b border-dotted border-neutral-300 pb-0.5">
                      <span className="ts-wb-field-label font-bold text-neutral-700">محافظة الزبون:</span>
                      <span className="ts-wb-field-val font-semibold text-black mr-1">{cityName}</span>
                    </div>
                    <div className="ts-wb-field text-[10.5px] border-b border-dotted border-neutral-300 pb-0.5">
                      <span className="ts-wb-field-label font-bold text-neutral-700">منطقة الزبون:</span>
                      <span className="ts-wb-field-val font-semibold text-black mr-1">{areaName}</span>
                    </div>
                    {formattedPrice ? (
                      <div className="ts-wb-field text-[10.5px] border-b border-dotted border-neutral-300 pb-0.5">
                        <span className="ts-wb-field-label font-bold text-neutral-700">المبلغ:</span>
                        <span className="ts-wb-field-val font-extrabold text-black mr-1">{formattedPrice}</span>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Bottom Row: Merchant QR (Left) */}
                <div className="ts-wb-bottom flex justify-end items-center gap-2.5 pt-1">
                  <div className="ts-wb-merchant-text text-right text-[9.5px] leading-snug max-w-[125px] text-neutral-800">
                    <div className="ts-wb-merchant-title text-xs font-extrabold text-black mb-0.5">للتاجر</div>
                    <div>قم بمسح كود الـ QR للحصول على معلومات الزبون الكاملة</div>
                  </div>
                  <div className="p-1 bg-white border border-neutral-300 rounded">
                    <QRCodeSVG value={qrPayload} size={82} level="M" marginSize={1} />
                  </div>
                </div>

                {/* Footer */}
                <div className="ts-wb-footer text-center text-[11px] font-extrabold tracking-wider border-t border-neutral-300 pt-1.5" dir="ltr">
                  WWW.TAYERALSAAD.COM
                </div>
              </div>
            ) : (
              /* Compact HOB-style Scan Sticker */
              <div
                className="ts-sticker w-[300px] bg-white text-black border-2 border-black rounded-xl p-3.5 flex flex-col items-center gap-3 shadow-md"
                style={{ fontFamily: "'Segoe UI', Tahoma, Arial, system-ui, sans-serif" }}
              >
                {/* Bold Logo */}
                <div className="ts-st-brand flex items-center gap-2">
                  <BrandMarkSvg size={38} />
                  <span className="ts-st-brand-name text-2xl font-black tracking-tight">طير السعد</span>
                </div>

                {/* Scan Pill Banner */}
                <div className="ts-st-banner w-full bg-black text-white rounded-full py-1.5 px-4 flex items-center justify-center gap-2.5 text-sm font-extrabold">
                  <span>امسح لاستلام الطلب</span>
                  <span className="ts-st-banner-sep w-[1.5px] h-4 bg-white/60 inline-block" />
                  <ScanBadgeIconSvg />
                </div>

                {/* QR with 4 Bold Corner Brackets */}
                <div className="ts-st-qr-frame relative p-3 inline-flex items-center justify-center">
                  <span className="ts-corner ts-corner-tl absolute top-0 left-0 w-5 h-5 border-t-4 border-l-4 border-black rounded-tl-lg" />
                  <span className="ts-corner ts-corner-tr absolute top-0 right-0 w-5 h-5 border-t-4 border-r-4 border-black rounded-tr-lg" />
                  <span className="ts-corner ts-corner-bl absolute bottom-0 left-0 w-5 h-5 border-b-4 border-l-4 border-black rounded-bl-lg" />
                  <span className="ts-corner ts-corner-br absolute bottom-0 right-0 w-5 h-5 border-b-4 border-r-4 border-black rounded-br-lg" />
                  <QRCodeSVG value={qrPayload} size={156} level="H" marginSize={1} />
                </div>

                {/* Bottom Info Pill Bar */}
                <div className="ts-st-footer w-full bg-black text-white rounded-full py-1.5 px-2 flex items-center justify-between gap-1.5" dir="ltr">
                  <div className="ts-st-store flex items-center gap-1 text-[11px] font-bold truncate max-w-[34%] pl-1">
                    <StoreIconSvg />
                    <span className="truncate">{senderName}</span>
                  </div>
                  <div className="ts-st-loc-wrap flex items-center gap-1 flex-1 min-w-0">
                    <PinIconSvg />
                    <span className="ts-st-white-pill bg-white text-black rounded-full px-2 py-0.5 text-[10.5px] font-extrabold truncate flex-1 text-center">
                      {cityName}
                    </span>
                  </div>
                  <span className="ts-st-code-pill bg-white text-black rounded-full px-2.5 py-0.5 font-mono text-[11px] font-black shrink-0">
                    {code}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="flex flex-row justify-between items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800" dir="rtl">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            إلغاء
          </Button>
          <Button onClick={handlePrint} className="gap-2 bg-primary hover:bg-primary/90">
            <Printer className="w-4 h-4" />
            طباعة الملصق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
