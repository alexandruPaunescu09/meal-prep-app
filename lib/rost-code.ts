/**
 * One text that lets Rost (the owner's personal app) find this project: the Supabase URL and the
 * public anon key, both of which the browser already receives. It grants nothing by itself. Rost
 * still asks for the account's email and password, and row level security decides what they can see.
 * `app` is this site's own address, where Rost asks for meal estimates.
 */
export function makeRostCode(url: string, anonKey: string, app?: string): string {
  const base64 = btoa(JSON.stringify({ u: url, k: anonKey, ...(app ? { a: app } : {}) }));
  return `rost1.${base64.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`;
}
