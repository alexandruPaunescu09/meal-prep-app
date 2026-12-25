"use client";

import { Link2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { makeRostCode } from "@/lib/rost-code";

/** Profile row for the owner: copies the code that connects Rost to this diary. */
export function RostConnectRow() {
  const toast = useToast();
  const copy = async () => {
    const code = makeRostCode(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Code copied. Paste it in Rost under Food, Connect.");
    } catch {
      toast.error("Your browser blocked copying. Try again from the installed app or over HTTPS.");
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="flex w-full items-center gap-3 min-h-[44px] text-left text-sm font-medium text-stone-900 hover:text-emerald-700"
    >
      <Link2 className="w-4 h-4 text-stone-500" aria-hidden="true" />
      <span className="flex-1">Copy Rost connection code</span>
    </button>
  );
}
