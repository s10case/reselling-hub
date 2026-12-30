// GET /functions/v1/email-manage?sid=...&exp=...&t=... — signed, short-lived "Manage my alerts" email link.
// Never grants a session directly (so a forwarded email cannot give account access).
// Redirects to /alerts/?signin=1&email=...: signed-in devices open settings immediately;
// signed-out devices see the sign-in modal pre-filled with their email to request a fresh code/link.
import { admin, hmacSign, timingSafeEq, SITE } from "../_shared/common.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function redirect(params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  return new Response(null, {
    status: 303,
    headers: {
      "Location": SITE + "/alerts/" + (qs ? "?" + qs : ""),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const sid = u.searchParams.get("sid") ?? "";
  const expStr = u.searchParams.get("exp") ?? "";
  const t = u.searchParams.get("t") ?? "";
  const exp = Number(expStr);

  if (!UUID_RE.test(sid) || !Number.isInteger(exp) || !t || !timingSafeEq(t, await hmacSign("manage:" + sid + ":" + expStr))) {
    return redirect({ signin: "1" });
  }
  if (exp < Math.floor(Date.now() / 1000)) {
    return redirect({ signin: "1", status: "expired" });
  }

  const { data: sub } = await admin.from("subscribers").select("email").eq("id", sid).maybeSingle();
  if (!sub?.email) return redirect({ signin: "1" });
  return redirect({ signin: "1", email: sub.email });
});
