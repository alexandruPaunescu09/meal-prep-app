"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { AuthSplitShell } from "@/components/auth-split-shell";

export default function ForgotPasswordPage() {
  const supabase = createClient();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/portal/set-password`,
    });
    setLoading(false);
    setSubmitted(true);
  }

  return (
    <AuthSplitShell>
      <div className="w-full max-w-sm p-8 bg-white rounded-2xl border border-stone-200 shadow-sm">
        <h1 className="text-xl font-bold text-stone-900 mb-1">
          Forgot password?
        </h1>
        <p className="text-sm text-stone-500 mb-6">
          We&apos;ll email you a link to reset it.
        </p>

        {submitted ? (
          <div className="space-y-4">
            <p className="text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 px-3.5 py-3 rounded-xl">
              If an account exists for that email, a reset link has been sent.
              Check your inbox.
            </p>
            <Link
              href="/login"
              className="block text-center text-sm text-emerald-700 hover:underline"
            >
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="forgot-email" className="block text-sm font-medium text-stone-700 mb-1">
                Email
              </label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-base md:text-sm text-stone-900 focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 px-4 bg-emerald-700 text-white font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
            >
              {loading ? "Sending..." : "Send reset link"}
            </button>
            <Link
              href="/login"
              className="block text-center text-sm text-stone-500 hover:underline"
            >
              Back to sign in
            </Link>
          </form>
        )}
      </div>
    </AuthSplitShell>
  );
}
