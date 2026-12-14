import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";

const newCode = () =>
  "TSL-" + Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();

export function SenderLabelsPage() {
  const [count, setCount] = useState(10);
  const [codes, setCodes] = useState<string[]>([]);
  return (
    <div dir="rtl" className="space-y-4">
      <style>{`@media print {
        @page { size: 50mm 50mm; margin: 0 }
        body * { visibility: hidden }
        #labels, #labels * { visibility: visible }
        #labels { position: absolute; inset: 0 0 auto 0; display: block }
        .label { width: 50mm; height: 49mm; break-after: page; border: 0 !important }
      }`}</style>
      <h1 className="text-xl font-semibold">ملصقات فارغة</h1>
      <div className="flex gap-2">
        <input type="number" min={1} max={100} value={count} onChange={(e) => setCount(Number(e.target.value))}
          className="h-10 w-24 rounded-md border bg-background px-3" />
        <Button onClick={() => setCodes(Array.from({ length: Math.min(Math.max(count, 1), 100) }, newCode))}>توليد</Button>
        <Button variant="outline" disabled={!codes.length} onClick={() => window.print()}>طباعة</Button>
      </div>
      <div id="labels" className="flex flex-wrap gap-2">
        {codes.map((c) => (
          <div key={c} className="label flex flex-col items-center justify-center gap-1 border bg-white p-2 text-black">
            <QRCodeSVG value={c} size={128} level="M" marginSize={2} />
            <span dir="ltr" className="font-mono text-sm">{c}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
