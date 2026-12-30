// POST /functions/v1/send-alerts?mode=weekly|instant|monthly — double opt-in alerts sender.
// Rule: no change, no email. Only confirmed subscribers. CAN-SPAM + RFC 8058 headers.
import { admin, verifyCronAuth, hmacToken, sendEmail, SITE, MAIL_ADDR, esc } from "../_shared/common.ts";

const ALL_STATES = new Set(["WA", "OR", "ID"]);
const CALC_URL = SITE + "/tools/auction-calculator/";
const FUNCTIONS_BASE = Deno.env.get("SUPABASE_URL") + "/functions/v1";

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dp = toRad(lat2 - lat1), dl = toRad(lng2 - lng1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

function houseMatches(sub: any, house: any): boolean {
  if (sub.followed.has(house.id)) return true;
  const p = sub.prefs;
  const states: string[] = Array.isArray(p.states) ? p.states : [];
  const chosen = (!states.length || (states.length === 3 && states.every((s: string) => ALL_STATES.has(s)))) ? [] : states;
  const hasLoc = !!(p.zip || p.lat != null);
  const radius = hasLoc ? p.radius_miles : null;
  const hasArea = chosen.length > 0 || hasLoc;
  if (!hasArea) return sub.followed.size === 0;
  if (chosen.length && !chosen.includes(house.state)) return false;
  if (radius != null) {
    if (p.lat == null || house.lat == null) return false;
    if (haversineMiles(p.lat, p.lng, house.lat, house.lng) > radius) return false;
  }
  return true;
}

Deno.serve(async (req) => {
  if (!(await verifyCronAuth(req))) return new Response("Unauthorized", { status: 401 });
  const u = new URL(req.url);
  const mode = u.searchParams.get("mode") ?? "weekly";
  const dryRun = u.searchParams.get("dry_run") === "1";
  if (!["instant", "weekly", "monthly"].includes(mode)) return new Response("Bad mode", { status: 400 });

  const todayIso = new Date().toISOString().slice(0, 10);
  const in14Iso = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const sinceIso = new Date(Date.now() - (mode === "monthly" ? 31 : mode === "weekly" ? 8 : 2) * 864e5).toISOString();

  const [subsRes, prefsRes, followsRes, housesRes, changesRes, upcomingRes, sendsRes] = await Promise.all([
    admin.from("subscribers").select("id,email,status").eq("status", "confirmed"),
    admin.from("preferences").select("*"),
    admin.from("followed_houses").select("subscriber_id,house_id"),
    admin.from("auction_houses").select("*").eq("active", true),
    admin.from("change_log").select("*").not("verified_at", "is", null).gte("verified_at", sinceIso),
    admin.from("upcoming_auctions").select("*"),
    admin.from("sends").select("subscriber_id,kind,dedupe_key").gte("sent_at", sinceIso),
  ]);

  const housesById = new Map<string, any>();
  for (const h of housesRes.data ?? []) housesById.set(h.id, h);
  const prefsBySub = new Map<string, any>();
  for (const p of prefsRes.data ?? []) prefsBySub.set(p.subscriber_id, p);
  const followsBySub = new Map<string, Set<string>>();
  for (const f of followsRes.data ?? []) {
    if (!followsBySub.has(f.subscriber_id)) followsBySub.set(f.subscriber_id, new Set());
    followsBySub.get(f.subscriber_id)!.add(f.house_id);
  }
  const sentKeys = new Set<string>();
  for (const s of sendsRes.data ?? []) sentKeys.add(`${s.subscriber_id}|${s.kind}|${s.dedupe_key}`);

  const upcomingWindow = (upcomingRes.data ?? []).filter((a: any) =>
    housesById.has(a.house_id) && (a.summary_only || (a.end_date && a.end_date >= todayIso && a.end_date <= in14Iso))
  );

  const dedupeBucket = mode === "weekly" ? todayIso : mode === "monthly" ? todayIso.slice(0, 7) : todayIso;
  let sent = 0, skipped = 0, errors = 0;

  for (const row of subsRes.data ?? []) {
    const prefs = prefsBySub.get(row.id);
    if (!prefs || prefs.frequency !== mode) { skipped++; continue; }
    const sub = { id: row.id, email: row.email, prefs, followed: followsBySub.get(row.id) ?? new Set<string>() };

    if (sentKeys.has(`${sub.id}|${mode}|${dedupeBucket}`)) { skipped++; continue; }

    const items: { section: string; title: string; detail: string; url: string; specific?: string }[] = [];

    for (const c of changesRes.data ?? []) {
      if (c.change_type === "premium_change" && !prefs.alert_premium_changes) continue;
      if (c.change_type === "new_house" && !prefs.alert_new_houses) continue;
      if (c.change_type === "new_content" && !prefs.alert_new_content) continue;
      if (c.house_id) {
        const h = housesById.get(c.house_id);
        if (!h || !houseMatches(sub, h)) continue;
        items.push({
          section: c.change_type === "premium_change" ? "Buyer's premium & fee changes" : "New auction houses",
          title: h.name + ` (${h.city}, ${h.state})`,
          detail: c.change_type === "premium_change"
            ? `${c.field ?? "Premium"}: ${c.old_value ?? "—"} → ${c.new_value ?? "—"}`
            : (c.title ?? "Added to the PNW directory"),
          url: c.url || h.website || (SITE + "/auction-houses/"),
          specific: c.change_type === "premium_change"
            ? (c.field && !/premium/i.test(c.field) ? "Auction fees changed at " : "Buyer's premium changed at ") + h.name
            : c.change_type === "new_house" ? "New PNW auction house: " + h.name : undefined,
        });
      } else if (c.change_type === "new_content") {
        items.push({
          section: "New tools & guides",
          title: c.title ?? "New resource on ShippityShop",
          detail: c.new_value ?? "",
          url: c.url || SITE,
          specific: "New on ShippityShop Reselling Hub: " + (c.title ?? "new reseller tool or guide"),
        });
      }
    }

    if (mode !== "instant" && prefs.alert_weekly_digest) {
      for (const a of upcomingWindow) {
        const h = housesById.get(a.house_id);
        if (!h || !houseMatches(sub, h)) continue;
        items.push({
          section: "Upcoming auctions (next 14 days)",
          title: `${h.name}: ${a.title}`,
          detail: [a.end_date ? `Closes ${a.end_date}` : "", a.premium_shown ? `Premium: ${a.premium_shown}` : ""].filter(Boolean).join(" · "),
          url: a.catalog_url,
        });
      }
    }

    // Rule: no change, no email.
    if (items.length === 0) { skipped++; continue; }

    const tok = await hmacToken(sub.id);
    const unsub = `${FUNCTIONS_BASE}/unsubscribe?sid=${sub.id}&t=${tok}`;
    const manage = `${SITE}/alerts/manage/`;
    const subjectBase = items.length === 1 && items[0].specific
      ? items[0].specific
      : mode === "weekly" ? "Your weekly PNW auction digest"
      : mode === "monthly" ? "Your monthly PNW auction digest"
      : "New updates for your PNW auction houses (" + items.length + ")";
    const subject = subjectBase.split(/\r?\n/).join(" ") + " – ShippityShop";

    const htmlList = items.slice(0, 30).map((it) =>
      `<li style="margin:0 0 10px"><strong>${esc(it.title)}</strong>${it.detail ? "<br>" + esc(it.detail) : ""}<br><a href="${esc(it.url)}">View source</a></li>`
    ).join("");
    const html = `<div style="font-family:system-ui,sans-serif;max-width:600px;color:#1b2430">` +
      `<h2 style="margin:0 0 12px">PNW Auction House Updates</h2>` +
      `<ul style="padding-left:18px">${htmlList}</ul>` +
      `<p><a href="${CALC_URL}">Open the Auction Max-Bid Calculator</a></p>` +
      `<hr><p style="font-size:12px;color:#5a6578">` +
      `<a href="${manage}">Manage my alerts</a> &middot; <a href="${unsub}">Unsubscribe</a><br>` +
      `Sent by ShippityShop Alerts (Shippity Shop LLC).<br>${esc(MAIL_ADDR)}<br>We never sell or share your email address.</p></div>`;

    const text = items.slice(0, 30).map((it) =>
      `- ${it.title}${it.detail ? " — " + it.detail : ""}\n  ${it.url}`
    ).join("\n") + `\n\nManage: ${manage}\nUnsubscribe: ${unsub}\nShippity Shop LLC, ${MAIL_ADDR}`;

    if (dryRun) { sent++; continue; }

    try {
      await sendEmail(sub.email, subject, html, text, {
        "List-Unsubscribe": `<${unsub}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }, `alert-${mode}/${sub.id}-${dedupeBucket}`);
      await admin.from("sends").upsert({ subscriber_id: sub.id, kind: mode, dedupe_key: dedupeBucket, status: "sent" });
      sent++;
    } catch (e) {
      console.error("Send failed for", sub.id, String(e));
      errors++;
    }
  }

  return new Response(JSON.stringify({ ok: true, mode, dryRun, sent, skipped, errors }), {
    headers: { "Content-Type": "application/json" },
  });
});
