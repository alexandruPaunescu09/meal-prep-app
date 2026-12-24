import { createClient } from "@supabase/supabase-js";

/**
 * Guard for routes that Rost, the owner's personal app, calls. Rost runs outside this site, so it sends the
 * access token of its own sign-in instead of a cookie. Only an admin passes, because these routes cost money.
 * Returns the user's id, or the status to answer with.
 */
export async function requireOwner(req: Request): Promise<{ ok: true; userId: string } | { ok: false; status: 401 | 403 }> {
  const token = req.headers.get("authorization")?.match(/^Bearer ([\w.-]{20,4000})$/)?.[1];
  if (!token) return { ok: false, status: 401 };
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // Asks the auth server, so an expired or invented token is never trusted.
  const { data } = await supabase.auth.getUser(token);
  if (!data.user) return { ok: false, status: 401 };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  return profile?.role === "admin" ? { ok: true, userId: data.user.id } : { ok: false, status: 403 };
}
