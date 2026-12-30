// POST /functions/v1/subscribe — start double opt-in. DRAFT.
import { admin, cors, json, randomToken, sha256, sendEmail, SITE, footerHtml, esc, MAIL_ADDR } from "../_shared/common.ts";

const RADII = [10, 25, 50, 100, 250];
const ONETIME_TYPES = ["estate", "liquidation", "vehicles_equipment", "restaurant", "tools", "other"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function geocode(input: string): Promise<{ zip: string | null; lat: number | null; lng: number | null }> {
  const s = input.trim();
  // A plain ZIP: use the cached centroid table if loaded.
  if (/^\d{5}$/.test(s)) {
    const { data } = await admin.from("zip_centroids").select("lat,lng").eq("zip", s).maybeSingle();
    if (data) return { zip: s, lat: data.lat, lng: data.lng };
  }
  // Otherwise ask Nominatim once. The typed street address itself is never stored.
  const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=us&limit=1&addressdetails=1&q=" + encodeURIComponent(s);
  const r = await fetch(url, { headers: { "User-Agent": "ShippityShop-alerts/1.0 (reselling.shippityshop.com)" } });
  if (!r.ok) return { zip: /^\d{5}$/.test(s) ? s : null, lat: null, lng: null };
  const arr = await r.json();
  if (!arr.length) return { zip: /^\d{5}$/.test(s) ? s : null, lat: null, lng: null };
  const pc = arr[0].address?.postcode?.slice(0, 5);
  const zip = /^\d{5}$/.test(s) ? s : (/^\d{5}$/.test(pc ?? "") ? pc : null);
  return { zip, lat: parseFloat(arr[0].lat), lng: parseFloat(arr[0].lon) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  let b: any;
  try { b = await req.json(); } catch { return json(req, { error: "Bad request" }, 400); }
  if (b.website) return json(req, { ok: true }); // honeypot: pretend success
  const email = String(b.email ?? "").trim();
  if (!EMAIL_RE.test(email) || email.length > 254) return json(req, { error: "Please enter a valid email address." }, 400);

  const states = Array.isArray(b.states) ? b.states.filter((s: string) => ["WA", "OR", "ID"].includes(s)) : [];
  const radius = b.radius_miles == null ? null : Number(b.radius_miles);
  if (radius !== null && !RADII.includes(radius)) return json(req, { error: "Invalid radius." }, 400);
  const frequency = ["instant", "weekly", "monthly"].includes(b.frequency) ? b.frequency : "weekly";
  const houseIds: string[] = Array.isArray(b.house_ids) ? b.house_ids.filter((x: unknown) => typeof x === "string").slice(0, 60) : [];
  const onetimeTypes: string[] = Array.isArray(b.onetime_types)
    ? b.onetime_types.filter((x: unknown) => typeof x === "string" && ONETIME_TYPES.includes(x))
    : [];
  const rawKw = Array.isArray(b.onetime_keywords) ? b.onetime_keywords : typeof b.onetime_keywords === "string" ? b.onetime_keywords.split(",") : [];
  const onetimeKeywords: string[] = [...new Set(rawKw.map((x: unknown) => String(x ?? "").trim().toLowerCase()).filter((x: string) => x.length >= 2 && x.length <= 40))].slice(0, 20);

  let loc = { zip: null as string | null, lat: null as number | null, lng: null as number | null };
  if (b.zip && typeof b.zip === "string" && b.zip.length <= 200) loc = await geocode(b.zip);

  const confirmToken = randomToken();
  const unsubToken = randomToken();
  const norm = email.toLowerCase();
  const { data: existing } = await admin.from("subscribers").select("id,status").eq("email_normalized", norm).maybeSingle();
  let sid: string;
  if (existing && existing.status === "confirmed") {
    // Don't reveal whether an email is registered; send a manage link instead.
    return json(req, { ok: true, message: "Check your email." });
  }
  if (existing) {
    sid = existing.id;
    await admin.from("subscribers").update({ status: "pending", confirm_token_hash: await sha256(confirmToken),
      confirm_sent_at: new Date().toISOString(), unsubscribe_token_hash: await sha256(unsubToken) }).eq("id", sid);
  } else {
    const { data, error } = await admin.from("subscribers").insert({ email, status: "pending",
      confirm_token_hash: await sha256(confirmToken), confirm_sent_at: new Date().toISOString(),
      unsubscribe_token_hash: await sha256(unsubToken), consent_at: new Date().toISOString(),
      consent_text: "Yes, send me the alerts I selected. I can change or cancel them anytime." }).select("id").single();
    if (error) return json(req, { error: "Could not save. Please try again later." }, 500);
    sid = data.id;
  }
  await admin.from("preferences").upsert({ subscriber_id: sid, zip: loc.zip, lat: loc.lat, lng: loc.lng,
    radius_miles: loc.lat == null ? null : radius, states: states.length ? states : ["WA", "OR", "ID"],
    alert_premium_changes: !!b.alert_premium_changes, alert_new_houses: !!b.alert_new_houses,
    alert_weekly_digest: !!b.alert_weekly_digest, alert_new_content: !!b.alert_new_content,
    alert_onetime_nearby: !!b.alert_onetime_nearby, onetime_include_regular: b.alert_onetime_nearby === true && b.onetime_include_regular === true, onetime_types: onetimeTypes, onetime_keywords: onetimeKeywords, frequency });
  if (houseIds.length) {
    const { data: valid } = await admin.from("auction_houses").select("id").in("id", houseIds);
    await admin.from("followed_houses").delete().eq("subscriber_id", sid);
    if (valid?.length) await admin.from("followed_houses").insert(valid.map((h: any) => ({ subscriber_id: sid, house_id: h.id })));
  }
  const base = Deno.env.get("SUPABASE_URL") + "/functions/v1";
  const link = base + "/confirm?sid=" + sid + "&t=" + confirmToken;

  const { data: tracked } = await admin.from("followed_houses").select("auction_houses(name)").eq("subscriber_id", sid);
  const followedNames: string[] = (tracked ?? []).flatMap((row: any) => {
    const h = Array.isArray(row.auction_houses) ? row.auction_houses[0] : row.auction_houses;
    return h?.name ? [String(h.name)] : [];
  }).sort();
  const stateNames: Record<string, string> = { WA: "Washington", OR: "Oregon", ID: "Idaho" };
  const chosenStates: string[] = states.length ? states : ["WA", "OR", "ID"];
  const areaParts = [chosenStates.map((x: string) => stateNames[x]).join(", ")];
  if (loc.lat != null && radius != null)
    areaParts.push("within " + radius + " miles of " + (loc.zip ? "ZIP " + loc.zip : "the location you chose"));
  const types: string[] = [];
  if (b.alert_premium_changes) types.push("buyer's premium and fee changes");
  if (b.alert_new_houses) types.push("new auction houses");
  if (b.alert_weekly_digest) types.push("upcoming auctions");
  if (b.alert_onetime_nearby) types.push("one-time auctions near you");
  if (b.alert_new_content) types.push("new reseller tools and guides");
  const intro = "You just signed up to track Pacific Northwest (PNW) auction houses in Washington, Oregon and Idaho on ShippityShop. Please confirm your email to start tracking the auction houses you follow and the area you selected.";
  const details = ["Area: " + areaParts.join(", ")];
  if (followedNames.length) {
    details.push("Auction houses you follow: " + followedNames.slice(0, 10).join(", ") +
      (followedNames.length > 10 ? " and " + (followedNames.length - 10) + " more" : ""));
  }
  if (types.length) details.push("Alerts: " + types.join(", "));
  details.push("Frequency: " + (frequency === "instant" ? "daily check for new changes (8 AM PT)" :
    frequency === "monthly" ? "monthly, on the 1st (7:30 AM PT)" : "weekly, on Mondays (7 AM PT)"));
  const noChange = "We only email you when there's something new that matches your settings.";
  const ignore = "If you didn't sign up to track PNW auction houses, ignore this email and you won't receive any alerts.";
  const html = "<h2>Confirm your PNW auction house alerts</h2><p>" + esc(intro) + "</p><ul>" +
    details.map((d) => "<li>" + esc(d) + "</li>").join("") + '</ul><p><a href="' + esc(link) +
    '">Confirm my auction house alerts</a></p><p>' + esc(noChange) + "</p><p>" + esc(ignore) + "</p>" + footerHtml();
  const nl = String.fromCharCode(10);
  const text = "Confirm your PNW auction house alerts" + nl + nl + intro + nl + nl +
    details.map((d) => "- " + d).join(nl) + nl + nl + "Confirm my auction house alerts: " + link +
    nl + nl + noChange + nl + nl + ignore + nl + nl + "Shippity Shop LLC" + nl + MAIL_ADDR;
  await sendEmail(email, "Confirm your auction house alerts – ShippityShop", html, text);
  await admin.from("sends").upsert({ subscriber_id: sid, kind: "confirm", dedupe_key: confirmToken.slice(0, 12), status: "sent" });
  return json(req, { ok: true, message: "Check your email and click the confirmation link." });
});
