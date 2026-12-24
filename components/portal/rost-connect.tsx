"use client";

import { ChevronDown, Copy, Link2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { encode } from "@/lib/qr";
import { makeRostCode } from "@/lib/rost-code";

/** Profile row for the owner: the code that connects Rost to this diary, to scan or to copy. */
export function RostConnectRow() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 min-h-[44px] text-left text-sm font-medium text-gray-900 hover:text-emerald-700"
      >
        <Link2 className="w-4 h-4 text-gray-400" aria-hidden="true" />
        <span className="flex-1">Rost connection code</span>
        <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && <RostCode />}
    </div>
  );
}

/** Rendered only after a tap, so `window` is there. */
function RostCode() {
  const toast = useToast();
  const code = makeRostCode(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, window.location.origin);
  const { size, path } = useMemo(() => {
    const rows = encode(code);
    return { size: rows.length, path: rows.map((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("") };
  }, [code]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Code copied. Paste it in Rost under Food, Connect.");
    } catch {
      toast.error("Your browser blocked copying. Try again from the installed app or over HTTPS.");
    }
  };
  return (
    <div className="grid justify-items-center gap-3 pt-2 pb-4">
      <p className="text-sm text-gray-600">In Rost: Food, Connect, &quot;Scan the code&quot;. On the same phone, copy it instead.</p>
      {/* Black on white in every theme, because cameras need that. */}
      <svg role="img" aria-label="QR code with the Rost connection code" viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" className="w-full max-w-[280px] rounded-lg">
        <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      <button type="button" onClick={copy} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-emerald-700">
        <Copy className="w-4 h-4" aria-hidden="true" />
        Copy the code
      </button>
    </div>
  );
}
