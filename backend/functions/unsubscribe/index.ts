// GET/POST /functions/v1/unsubscribe?sid=...&t=... — one-click unsubscribe (RFC 8058 POST supported). DRAFT.
import { admin, hmacToken, timingSafeEq, SITE } from "../_shared/common.ts";

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const sid = u.searchParams.get("sid") ?? "", t = u.searchParams.get("t") ?? "";
  if (!sid || !timingSafeEq(t, await hmacToken(sid))) return new Response("Invalid unsubscribe link.", { status: 400 });
  await admin.from("subscribers").update({ status: "unsubscribed", unsubscribed_at: new Date().toISOString() }).eq("id", sid);
  if (req.method === "POST") return new Response("Unsubscribed", { status: 200 });
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Unsubscribed</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px"><h1>You\'re unsubscribed</h1><p>You won\'t get any more alerts. You can sign up again anytime.</p><p><a href="' + SITE + '/">Back to the hub</a></p></body></html>',
    { headers: { "Content-Type": "text/html; charset=utf-8" } });
});
