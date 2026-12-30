// Shared helpers for alerts edge functions (Deno / Supabase Edge Functions).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
export const SITE = Deno.env.get("SITE_URL") ?? "https://reselling.shippityshop.com";
export const FROM = Deno.env.get("ALERTS_FROM") ?? "ShippityShop Alerts <alerts@shippityshop.com>";
export const REPLY_TO = Deno.env.get("ALERTS_REPLY_TO") ?? "mike@shippityshop.com";
export const MAIL_ADDR = Deno.env.get("MAILING_ADDRESS") ?? "Shippity Shop LLC, 1712 6th Ave, Suite 100 PMB 1181, Tacoma, WA 98405";
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://reselling.shippityshop.com,https://tools.shippityshop.com").split(",").map((s) => s.trim());

const secretCache = new Map<string, string>();
export async function getSecret(vaultName: string, envKey: string): Promise<string> {
  const envVal = Deno.env.get(envKey);
  if (envVal) return envVal;
  const cached = secretCache.get(vaultName);
  if (cached) return cached;
  const { data, error } = await admin.rpc("get_internal_secret", { secret_name: vaultName });
  if (error || !data) throw new Error(`Missing secret ${envKey} / vault:${vaultName}`);
  secretCache.set(vaultName, String(data));
  return String(data);
}

export function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED.includes(o) ? o : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };
}
export const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

export function randomToken(bytes = 32) {
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function hmacSign(payload: string) {
  const secret = await getSecret("unsubscribe_secret", "UNSUBSCRIBE_SECRET");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}
export async function hmacToken(id: string) {
  return hmacSign(id);
}
export function timingSafeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export async function verifyCronAuth(req: Request): Promise<boolean> {
  const got = req.headers.get("x-cron-secret") ?? "";
  if (!got) return false;
  try {
    const expected = await getSecret("cron_secret", "CRON_SECRET");
    return timingSafeEq(got, expected);
  } catch {
    return false;
  }
}
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text: string,
  headers: Record<string, string> = {},
  idempotencyKey?: string,
) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured in Supabase Edge Function Secrets");
  const reqHeaders: Record<string, string> = {
    Authorization: "Bearer " + apiKey,
    "Content-Type": "application/json",
  };
  if (idempotencyKey) reqHeaders["Idempotency-Key"] = idempotencyKey.slice(0, 256);
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: reqHeaders,
    body: JSON.stringify({ from: FROM, reply_to: REPLY_TO, to: [to], subject, html, text, headers }),
  });
  if (!r.ok) {
    const errText = await r.text().catch(() => "");
    throw new Error("Resend error " + r.status + ": " + errText.slice(0, 200));
  }
  return await r.json();
}
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export function footerHtml(unsub?: string) {
  return '<hr><p style="font-size:12px;color:#5a6578">Sent by ShippityShop Alerts (Shippity Shop LLC).<br>' + esc(MAIL_ADDR) +
    (unsub ? '<br><a href="' + unsub + '">Unsubscribe</a>' : "") + "</p>";
}
