// GET/POST /functions/v1/unsubscribe?sid=...&t=... — one-click unsubscribe (RFC 8058 POST supported).
import { admin, hmacToken, timingSafeEq, SITE } from "../_shared/common.ts";

function redirect(status?: string) {
  return new Response(null, { status: 303, headers: {
    "Location": SITE + "/alerts/unsubscribed/" + (status ? "?status=" + encodeURIComponent(status) : ""),
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const sid = u.searchParams.get("sid") ?? "", t = u.searchParams.get("t") ?? "";
  if (!sid || !timingSafeEq(t, await hmacToken(sid))) {
    if (req.method === "POST") return new Response("Invalid unsubscribe link.", { status: 400 });
    return redirect("invalid");
  }
  const { error } = await admin.from("subscribers").update({ status: "unsubscribed", unsubscribed_at: new Date().toISOString() }).eq("id", sid);
  if (req.method === "POST") return new Response("Unsubscribed", { status: 200 });
  if (error) {
    console.error("Unsubscribe failed", error.message);
    return redirect("error");
  }
  return redirect();
});
