// GET /functions/v1/confirm?sid=...&t=... — finish double opt-in. DRAFT.
import { admin, sha256, timingSafeEq, SITE } from "../_shared/common.ts";

function page(title: string, msg: string) {
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + title +
    '</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px"><h1>' + title + "</h1><p>" + msg +
    '</p><p><a href="' + SITE + '/alerts/manage/">Manage my alerts</a> &middot; <a href="' + SITE + '/">Back to the hub</a></p></body></html>',
    { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const sid = u.searchParams.get("sid") ?? "", t = u.searchParams.get("t") ?? "";
  const { data: s } = await admin.from("subscribers").select("id,status,confirm_token_hash,confirm_sent_at").eq("id", sid).maybeSingle();
  if (!s || !s.confirm_token_hash || !timingSafeEq(await sha256(t), s.confirm_token_hash)) return page("Link not valid", "This confirmation link is invalid or was already used.");
  if (s.status === "confirmed") return page("Already confirmed", "Your alerts are already active.");
  if (s.confirm_sent_at && Date.now() - Date.parse(s.confirm_sent_at) > 7 * 864e5) return page("Link expired", "Please sign up again to get a new confirmation link.");
  await admin.from("subscribers").update({ status: "confirmed", confirmed_at: new Date().toISOString(), confirm_token_hash: null }).eq("id", sid);
  return page("You're confirmed", "Your alerts are on. You'll only get the alerts you chose.");
});
