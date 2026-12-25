"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Camera, Loader2, ScanBarcode, WifiOff } from "lucide-react";
import type { CatalogItem } from "@/lib/supabase/types";
import BarcodeScanner from "@/components/barcode-scanner";
import LabelPhotoFlow from "@/components/portal/label-photo-flow";

const LOOKUP_TIMEOUT_MS = 12000;

type Phase =
  | { kind: "idle" }
  | { kind: "loading"; code: string }
  | { kind: "failed"; code: string; reason: string; message: string };

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/**
 * Scan tab of the add-food sheet: opens the camera scanner (manual entry fallback), looks the code up
 * and hands the catalog item to `onPick` so the normal amount picker logs it. When nothing usable is
 * found, or the product database is busy, it offers the label-photo path (`LabelPhotoFlow`, FD-5), carrying the
 * scanned barcode.
 */
export default function BarcodeLookup({ onPick }: { onPick: (item: CatalogItem) => void }) {
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );
  const [scanning, setScanning] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  // Label-photo flow open: `barcode` is the scanned code, or null when started without a scan.
  const [labelFlow, setLabelFlow] = useState<{ barcode: string | null } | null>(null);
  const latest = useRef(0);
  const ctrl = useRef<AbortController | null>(null);

  // Leaving the Scan tab (or closing the sheet) unmounts this: cancel the request and ignore any answer.
  useEffect(
    () => () => {
      latest.current++;
      ctrl.current?.abort();
    },
    []
  );

  async function lookup(code: string) {
    const id = ++latest.current;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const timer = setTimeout(() => c.abort(), LOOKUP_TIMEOUT_MS);
    setScanning(false);
    setPhase({ kind: "loading", code });
    try {
      const r = await fetch(`/api/portal/foods/barcode?code=${encodeURIComponent(code)}`, { signal: c.signal });
      const j = (await r.json().catch(() => ({}))) as {
        item?: CatalogItem;
        error?: string;
        message?: string;
      };
      if (id !== latest.current) return;
      if (r.ok && j.item) {
        setPhase({ kind: "idle" });
        onPick(j.item);
        return;
      }
      setPhase({
        kind: "failed",
        code,
        reason: j.error ?? "lookup_failed",
        message: j.message ?? "Couldn't look up this barcode. Try again.",
      });
    } catch {
      if (id !== latest.current) return;
      setPhase({
        kind: "failed",
        code,
        reason: "lookup_failed",
        message: c.signal.aborted
          ? "This is taking too long. Try again."
          : "Couldn't reach the server. Check your connection and try again.",
      });
    } finally {
      clearTimeout(timer);
    }
  }

  const canRetry = phase.kind === "failed" && (phase.reason === "lookup_failed" || phase.reason === "database_busy");
  const offerLabel =
    phase.kind === "failed" && ["not_found", "incomplete_data", "database_busy"].includes(phase.reason);

  if (labelFlow) {
    return (
      <LabelPhotoFlow
        barcode={labelFlow.barcode}
        onPick={(item) => {
          setLabelFlow(null);
          setPhase({ kind: "idle" });
          onPick(item);
        }}
        onCancel={() => setLabelFlow(null)}
      />
    );
  }

  return (
    <div className="space-y-3">
      {!online && (
        <p className="flex items-center gap-2 text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          Scanning needs a connection. You can still use Quick add offline.
        </p>
      )}

      <button
        type="button"
        onClick={() => setScanning(true)}
        disabled={!online || phase.kind === "loading"}
        className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 disabled:opacity-50"
      >
        <ScanBarcode className="w-5 h-5" />
        {phase.kind === "failed" ? "Scan again" : "Scan a barcode"}
      </button>

      {phase.kind === "idle" && (
        <p className="text-sm text-stone-500">
          Scan the barcode on a packaged product, or type its number, to find its nutrition.
        </p>
      )}

      {phase.kind === "loading" && (
        <p role="status" className="flex items-center gap-2 text-sm text-stone-600">
          <Loader2 className="w-4 h-4 animate-spin" />
          Looking up {phase.code}…
        </p>
      )}

      {phase.kind === "failed" && (
        <div role="alert" className="space-y-3 rounded-lg border border-stone-200 bg-stone-50 p-3">
          <p className="text-sm text-stone-800" data-testid="barcode-error">
            {phase.message}
            {phase.reason !== "rate_limited" && !canRetry && (
              <span className="text-stone-500"> ({phase.code})</span>
            )}
          </p>
          {canRetry && (
            <button type="button" onClick={() => void lookup(phase.code)} className="text-sm font-medium underline">
              Try again
            </button>
          )}
          {offerLabel && (
            <button
              type="button"
              onClick={() => setLabelFlow({ barcode: phase.code })}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              <Camera className="w-4 h-4" />
              Photograph the label
            </button>
          )}
        </div>
      )}

      {phase.kind !== "loading" && !offerLabel && (
        <button
          type="button"
          onClick={() => setLabelFlow({ barcode: null })}
          className="w-full text-center text-sm font-medium text-stone-600 underline"
        >
          No barcode? Photograph the label
        </button>
      )}

      {scanning && <BarcodeScanner onDetected={(code) => void lookup(code)} onClose={() => setScanning(false)} />}
    </div>
  );
}
