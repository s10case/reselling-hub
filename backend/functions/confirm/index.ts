// GET /functions/v1/confirm?sid=...&t=... — finish double opt-in and create or link the subscriber's Auth user.
import { admin, sha256, timingSafeEq, SITE } from "../_shared/common.ts";

function redirect(status?: string) {
  return new Response(null, { status: 303, headers: {
    "Location": SITE + "/alerts/confirmed/" + (status ? "?status=" + encodeURIComponent(status) : ""),
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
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
    return redirect("invalid");
  const { data: s, error: readError } = await admin.from("subscribers")
    .select("id,email,status,auth_user_id,confirm_token_hash,confirm_sent_at").eq("id", sid).maybeSingle();
  if (readError) {
    console.error("Confirmation lookup failed", readError.message);
    return redirect("retry");
  }
  const tokenHash = await sha256(t);
  if (!s || !s.confirm_token_hash || !timingSafeEq(tokenHash, s.confirm_token_hash))
    return redirect("invalid");

  // A confirmed row retains its token only if Auth setup needs to be retried.
  if (s.status !== "confirmed") {
    if (s.confirm_sent_at && Date.now() - Date.parse(s.confirm_sent_at) > 7 * 864e5)
      return redirect("expired");
    const { data: changed, error } = await admin.from("subscribers")
      .update({ status: "confirmed", confirmed_at: new Date().toISOString() })
      .eq("id", sid).eq("confirm_token_hash", tokenHash).eq("status", s.status)
      .select("id").maybeSingle();
    if (error || !changed)
      return redirect("retry");
  }

  try {
    await ensureAuthUser({ ...s, status: "confirmed" });
    const { error } = await admin.from("subscribers").update({ confirm_token_hash: null })
      .eq("id", sid).eq("confirm_token_hash", tokenHash);
    if (error) throw error;
  } catch (e) {
    console.error("Auth setup after confirmation failed", s.id, e instanceof Error ? e.message : JSON.stringify(e));
    return redirect("retry-signin");
  }
  return redirect();
});
