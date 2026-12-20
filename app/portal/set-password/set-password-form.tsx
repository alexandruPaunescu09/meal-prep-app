"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";

export default function SetPasswordForm({ alreadySet = false }: { alreadySet?: boolean }) {
  const router = useRouter();
  const supabase = createClient();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    const { error: pwErr } = await supabase.auth.updateUser({ password });
    if (pwErr) {
      setError(pwErr.message);
      setLoading(false);
      return;
    }

    const { error: metaErr } = await supabase.auth.updateUser({
      data: { password_set: true },
    });
    if (metaErr) {
      setError(metaErr.message);
      setLoading(false);
      return;
    }

    router.push(alreadySet ? "/portal/profile" : "/portal");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="set-pw-new" className="block text-sm font-medium text-stone-700 mb-1">
          New password
        </label>
        <div className="relative">
          <input
            id="set-pw-new"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
            autoFocus
            className="w-full pl-3 pr-11 py-2 border border-stone-300 rounded-lg text-base md:text-sm text-stone-900 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 px-3 text-stone-500 hover:text-stone-700 rounded-r-lg focus-visible:outline-2 focus-visible:outline-emerald-500"
          >
            {showPassword ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
      <div>
        <label htmlFor="set-pw-confirm" className="block text-sm font-medium text-stone-700 mb-1">
          Confirm password
        </label>
        <input
          id="set-pw-confirm"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          minLength={8}
          required
          className="w-full px-3 py-2 border border-stone-300 rounded-lg text-base md:text-sm text-stone-900 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={loading}
        className="w-full py-2 px-4 bg-emerald-700 text-white font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
      >
        {loading ? "Saving..." : alreadySet ? "Save new password" : "Set password"}
      </button>
    </form>
  );
}
