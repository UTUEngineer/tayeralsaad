import React, { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, Printer, Copy, Check, MapPin, Store, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { OrderPrintLabelModal, type PrintLabelTemplate } from "./OrderPrintLabelModal";

export type QRCodeOrderData = {
  id: string;
  trackingCode: string;
  status: string;
  price: number;
  receiverName: string;
  receiverPhone: string;
  dropAddress: string;
  area?: string | null;
  notes?: string | null;
  pickupAddress?: string | null;
  packageType?: string;
  paymentStatus?: string;
  city?: { name: string };
  sender?: { name: string; phone?: string };
};

interface OrderQRCodeProps {
  order: QRCodeOrderData;
  size?: number;
  showActions?: boolean;
  defaultTemplate?: PrintLabelTemplate;
  className?: string;
}

export const OrderQRCode: React.FC<OrderQRCodeProps> = ({
  order,
  size = 156,
  showActions = true,
  defaultTemplate = "waybill",
  className = "",
}) => {
  const [copied, setCopied] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const qrRef = useRef<HTMLDivElement>(null);

  const code = (order.trackingCode || order.id || "000000").toUpperCase();
  const trackingUrl = `${window.location.origin}/track/${encodeURIComponent(code)}`;
  const senderName = order.sender?.name?.trim() || "طير السعد";
  const cityName = order.city?.name?.trim() || "بغداد";

  const payloadObject = {
    app: "Tayr Al-Saad",
    orderId: order.id,
    trackingCode: code,
    status: order.status,
    sender: senderName,
    customer: {
      name: order.receiverName,
      phone: order.receiverPhone,
      address: order.dropAddress,
      city: cityName,
    },
    price: order.price > 0 ? `${order.price.toLocaleString("ar-IQ")} د.ع` : undefined,
    url: trackingUrl,
  };

  const payloadString = JSON.stringify(payloadObject);

  const handleDownloadPNG = () => {
    if (!qrRef.current) return;
    const svgNode = qrRef.current.querySelector("svg");
    if (!svgNode) return;

    const svgData = new XMLSerializer().serializeToString(svgNode);
    const canvas = document.createElement("canvas");
    const exportSize = Math.max(size * 2, 400);
    canvas.width = exportSize;
    canvas.height = exportSize;
    const ctx = canvas.getContext("2d");
    const img = new Image();

    img.onload = () => {
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL("image/png");
      const downloadLink = document.createElement("a");
      downloadLink.href = pngUrl;
      downloadLink.download = `QR-${code}.png`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
      toast.success("تم تحميل صورة الـ QR Code بنجاح");
    };

    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgData);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trackingUrl);
      setCopied(true);
      toast.success("تم نسخ رابط التتبع");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("فشل النسخ");
    }
  };

  return (
    <div className={`flex flex-col items-center gap-3.5 ${className}`}>
      {/* HOB-style crisp B&W QR card preview */}
      <div
        className="w-full max-w-[290px] bg-white text-black border-2 border-neutral-900 rounded-2xl p-3.5 shadow-sm flex flex-col items-center gap-3"
        dir="rtl"
      >
        {/* Top Scan Pill */}
        <div className="w-full bg-black text-white rounded-full py-1.5 px-4 flex items-center justify-center gap-2 text-xs font-extrabold">
          <span>امسح لاستلام الطلب</span>
          <span className="w-[1.5px] h-3.5 bg-white/50 inline-block" />
          <ScanLine className="w-4 h-4" />
        </div>

        {/* QR with 4 rounded viewfinder corner brackets */}
        <div ref={qrRef} className="relative p-3 inline-flex items-center justify-center bg-white">
          <span className="pointer-events-none absolute top-0 left-0 w-4 h-4 border-t-[3.5px] border-l-[3.5px] border-black rounded-tl-lg" />
          <span className="pointer-events-none absolute top-0 right-0 w-4 h-4 border-t-[3.5px] border-r-[3.5px] border-black rounded-tr-lg" />
          <span className="pointer-events-none absolute bottom-0 left-0 w-4 h-4 border-b-[3.5px] border-l-[3.5px] border-black rounded-bl-lg" />
          <span className="pointer-events-none absolute bottom-0 right-0 w-4 h-4 border-b-[3.5px] border-r-[3.5px] border-black rounded-br-lg" />
          <QRCodeSVG value={payloadString} size={size} level="H" marginSize={1} />
        </div>

        {/* Bottom Store / Location / Code pill bar */}
        <div
          className="w-full bg-black text-white rounded-full py-1 px-2 flex items-center justify-between gap-1.5"
          dir="ltr"
        >
          <div className="flex items-center gap-1 text-[10.5px] font-bold truncate max-w-[34%] pl-0.5">
            <Store className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{senderName}</span>
          </div>
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="bg-white text-black rounded-full px-2 py-0.5 text-[10px] font-extrabold truncate flex-1 text-center">
              {cityName}
            </span>
          </div>
          <span className="bg-white text-black rounded-full px-2 py-0.5 font-mono text-[10.5px] font-black shrink-0">
            {code}
          </span>
        </div>
      </div>

      {showActions && (
        <div className="flex flex-wrap items-center justify-center gap-2 w-full">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => setShowPrintModal(true)}
            className="flex items-center gap-1.5 text-xs rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Printer className="w-3.5 h-3.5" />
            طباعة الملصق (Print Label)
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownloadPNG}
            className="flex items-center gap-1.5 text-xs rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            تحميل PNG
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleCopy}
            className="flex items-center gap-1 text-xs rounded-lg"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "تم النسخ" : "نسخ الرابط"}
          </Button>
        </div>
      )}

      <OrderPrintLabelModal
        order={order}
        qrPayload={payloadString}
        trackingUrl={trackingUrl}
        defaultTemplate={defaultTemplate}
        open={showPrintModal}
        onOpenChange={setShowPrintModal}
      />
    </div>
  );
};
