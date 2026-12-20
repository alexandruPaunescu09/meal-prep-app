import { createServer } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import SetPasswordForm from "./set-password-form";
import { AuthSplitShell } from "@/components/auth-split-shell";

export default async function SetPasswordPage() {
  const supabase = await createServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Invited customers arrive without a password; everyone else is changing one.
  const alreadySet = user.user_metadata?.password_set === true;

  return (
    <AuthSplitShell>
      <div className="w-full max-w-sm p-8 bg-white rounded-2xl border border-stone-200 shadow-sm">
        <h1 className="text-xl font-bold text-stone-900 mb-1">
          {alreadySet ? "Change password" : "Set your password"}
        </h1>
        <p className="text-sm text-stone-500 mb-6">
          {user.email}
        </p>
        <SetPasswordForm alreadySet={alreadySet} />
        {alreadySet && (
          <Link
            href="/portal/profile"
            className="mt-4 block text-center text-sm font-medium text-stone-600 hover:text-stone-900"
          >
            Cancel
          </Link>
        )}
      </div>
    </AuthSplitShell>
  );
}
