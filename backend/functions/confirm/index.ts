// GET /functions/v1/confirm?sid=...&t=... — finish double opt-in and create or link the subscriber's Auth user.
import { admin, sha256, timingSafeEq, SITE } from "../_shared/common.ts";

function page(title: string, msg: string) {
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>' + title +
    '</title></head><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px"><h1>' + title + "</h1><p>" + msg +
    '</p><p><a href="' + SITE + '/alerts/manage/">Manage my alerts</a> &middot; <a href="' + SITE + '/">Back to the hub</a></p></body></html>',
    { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

type Subscriber = { id: string; email: string; status: string; auth_user_id: string | null };

// Called only after the subscriber has proven ownership of the email via double opt-in.
// Admin user creation with email_confirm sends no email.
async function ensureAuthUser(s: Subscriber): Promise<void> {
  const email = s.email.trim().toLowerCase();
  const matches = (u: any) => !!u && typeof u.email === "string" && u.email.trim().toLowerCase() === email;

  let user: any = null;
  if (s.auth_user_id) {
    const { data, error } = await admin.auth.admin.getUserById(s.auth_user_id);
    if (error && error.status !== 404) throw error;
    if (data?.user && !matches(data.user)) throw new Error("Linked Auth user has a different email");
    user = data?.user ?? null;
  }

  async function findExisting() {
    for (let p = 1; ; p++) {
      const { data, error } = await admin.auth.admin.listUsers({ page: p, perPage: 1000 });
      if (error) throw error;
      const found = data.users.find(matches);
      if (found) return found;
      if (data.users.length < 1000) return null;
    }
  }

  for (let attempt = 0; !user && attempt < 3; attempt++) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (!error && data.user) { user = data.user; break; }
    const exists = error && (error.code === "email_exists" || error.code === "user_already_exists" ||
      /already.*registered|already exists/i.test(error.message ?? ""));
    if (!exists) throw error ?? new Error("Could not create Auth user");
    user = await findExisting();
    if (!user) throw error;
  }
  if (!user || !matches(user)) throw new Error("Could not resolve Auth user");

  // An unverified pre-existing Auth account may have been created by someone else
  // with their own password. Replace it rather than confirming that account.
  if (!user.email_confirmed_at) {
    const { error: delError } = await admin.auth.admin.deleteUser(user.id);
    if (delError) throw delError;
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw error ?? new Error("Could not replace unverified Auth user");
    user = data.user;
  }

  // The on_auth_user_created trigger links new users; this also links existing users.
  const { data: linked, error: linkError } = await admin.from("subscribers")
    .update({ auth_user_id: user.id })
    .eq("id", s.id).eq("status", "confirmed")
    .select("id,auth_user_id").maybeSingle();
  if (linkError || !linked || linked.auth_user_id !== user.id) throw linkError ?? new Error("Could not link Auth user");
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const sid = u.searchParams.get("sid") ?? "", t = u.searchParams.get("t") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid) || !t)
    return page("Link not valid", "This confirmation link is invalid or was already used.");
  const { data: s, error: readError } = await admin.from("subscribers")
    .select("id,email,status,auth_user_id,confirm_token_hash,confirm_sent_at").eq("id", sid).maybeSingle();
  if (readError) {
    console.error("Confirmation lookup failed", readError.message);
    return page("Please try again", "We couldn't complete your confirmation. Please open the same link again in a moment.");
  }
  const tokenHash = await sha256(t);
  if (!s || !s.confirm_token_hash || !timingSafeEq(tokenHash, s.confirm_token_hash))
    return page("Link not valid", "This confirmation link is invalid or was already used.");

  // A confirmed row retains its token only if Auth setup needs to be retried.
  if (s.status !== "confirmed") {
    if (s.confirm_sent_at && Date.now() - Date.parse(s.confirm_sent_at) > 7 * 864e5)
      return page("Link expired", "Please sign up again to get a new confirmation link.");
    const { data: changed, error } = await admin.from("subscribers")
      .update({ status: "confirmed", confirmed_at: new Date().toISOString() })
      .eq("id", sid).eq("confirm_token_hash", tokenHash).eq("status", s.status)
      .select("id").maybeSingle();
    if (error || !changed)
      return page("Please try again", "We couldn't complete your confirmation. Please open the same link again in a moment.");
  }

  try {
    await ensureAuthUser({ ...s, status: "confirmed" });
    const { error } = await admin.from("subscribers").update({ confirm_token_hash: null })
      .eq("id", sid).eq("confirm_token_hash", tokenHash);
    if (error) throw error;
  } catch (e) {
    console.error("Auth setup after confirmation failed", s.id, e instanceof Error ? e.message : JSON.stringify(e));
    return page("Please try again", "Your alerts are confirmed, but we couldn't finish setting up sign-in. Please open the same link again in a moment to retry.");
  }
  return page("You're confirmed", "Your alerts are on. You'll only get the alerts you chose.");
});
