// POST /functions/v1/start-signin — passwordless email sign-in (magic link + one-time code) via Resend.
// Works even with Supabase public signup disabled: creates the auth user via admin API (unconfirmed until verified).
import { admin, cors, json, sha256, sendEmail, SITE, MAIL_ADDR, esc, footerHtml } from "../_shared/common.ts";

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const SITE_ORIGIN = new URL(SITE).origin;
const EMAIL_LIMIT_PER_HOUR = 3;
const IP_LIMIT_PER_HOUR = 10;

function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function sanitizeRedirect(raw: unknown): string {
  const fallback = SITE + "/alerts/";
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    const u = new URL(raw.trim(), SITE);
    if (u.origin !== SITE_ORIGIN) return fallback;
    u.hash = "";
    u.searchParams.delete("ss_token");
    u.searchParams.delete("ss_type");
    u.searchParams.delete("signin");
    u.searchParams.delete("email");
    return u.toString();
  } catch {
    return fallback;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "Invalid request" }, 400);
  }

  // Honeypot: silently succeed for bots without sending email or touching auth.
  if (typeof body.hp === "string" && body.hp.trim() !== "") {
    return json(req, { ok: true, message: "Check your email for your sign-in link and code." });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return json(req, { error: "Please enter a valid email address." }, 400);
  }

  const redirectBase = sanitizeRedirect(body.redirect_to);
  const ipHash = await sha256("ip:" + clientIp(req));
  const emailBucket = "email:" + email;
  const ipBucket = "ip:" + ipHash;
  const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();

  const [emailCountRes, ipCountRes] = await Promise.all([
    admin.from("signin_rate_limits").select("id", { count: "exact", head: true }).eq("bucket", emailBucket).gte("created_at", oneHourAgo),
    admin.from("signin_rate_limits").select("id", { count: "exact", head: true }).eq("bucket", ipBucket).gte("created_at", oneHourAgo),
  ]);

  if ((emailCountRes.count ?? 0) >= EMAIL_LIMIT_PER_HOUR) {
    return json(req, { error: "Too many sign-in emails sent to this address. Please check your inbox or wait an hour." }, 429);
  }
  if ((ipCountRes.count ?? 0) >= IP_LIMIT_PER_HOUR) {
    return json(req, { error: "Too many sign-in requests from your connection. Please wait an hour and try again." }, 429);
  }

  // Record attempt before calling generateLink / Resend to prevent bursts.
  await admin.from("signin_rate_limits").insert([{ bucket: emailBucket }, { bucket: ipBucket }]);

  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: redirectBase },
  });
  if (error || !data?.properties?.hashed_token) {
    console.error("generateLink failed:", error?.message ?? "no token");
    return json(req, { error: "Could not start sign-in right now. Please try again in a moment." }, 500);
  }

  const hashedToken = data.properties.hashed_token;
  const emailOtp = data.properties.email_otp ?? "";
  const verificationType = data.properties.verification_type ?? "magiclink";

  const linkUrl = new URL(redirectBase);
  linkUrl.searchParams.set("ss_token", hashedToken);
  linkUrl.searchParams.set("ss_type", verificationType);
  const directLink = linkUrl.toString();

  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;line-height:1.5;color:#101828">
<h2 style="margin:0 0 12px;color:#002868">Your ShippityShop sign-in link</h2>
<p>Click the button below to sign in to ShippityShop Reselling Hub and manage your followed auction houses and alerts:</p>
<p style="margin:20px 0"><a href="${esc(directLink)}" style="display:inline-block;background:#002868;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px">Sign in to ShippityShop</a></p>
${emailOtp ? `<p style="margin:18px 0 6px"><strong>Opening this on another device?</strong> Enter this ${emailOtp.length}-digit code on the page instead:</p>
<p style="margin:0 0 18px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:24px;font-weight:800;letter-spacing:2px;color:#002868;background:#eef2f9;display:inline-block;padding:10px 12px;max-width:100%;box-sizing:border-box;border-radius:8px">${esc(emailOtp)}</p>` : ""}
<p style="font-size:14px;color:#475467">This link and code expire in 1 hour and can only be used once. If you didn't request this, you can safely ignore this email.</p>
${footerHtml()}
</div>`;

  const nl = "\n";
  const text = "Your ShippityShop sign-in link" + nl + nl +
    "Click this link to sign in to ShippityShop Reselling Hub:" + nl +
    directLink + nl + nl +
    (emailOtp ? "Opening this on another device? Enter this " + emailOtp.length + "-digit code on the page instead: " + emailOtp + nl + nl : "") +
    "This link and code expire in 1 hour and can only be used once. If you didn't request this, you can ignore this email." + nl + nl +
    "Shippity Shop LLC" + nl + MAIL_ADDR;

  try {
    await sendEmail(email, "Your ShippityShop sign-in link", html, text);
  } catch (e) {
    console.error("Resend signin email failed:", e instanceof Error ? e.message : String(e));
    return json(req, { error: "Could not send the sign-in email. Please try again in a moment." }, 502);
  }

  return json(req, { ok: true, message: "We emailed a sign-in link and code to " + email + "." });
});
