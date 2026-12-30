// POST /functions/v1/send-alerts?mode=weekly|instant|monthly — verified-account alerts sender.
// Rules: no change = no email; confirmed subscribers only; at most ONE email per user per day;
// aggregated daily instant + closing-soon (<=7d) protection for digest users; CAN-SPAM + RFC 8058 headers.
import { admin, verifyCronAuth, hmacToken, hmacSign, sendEmail, SITE, MAIL_ADDR, esc } from "../_shared/common.ts";

const ALL_STATES = new Set(["WA", "OR", "ID"]);
const CALC_URL = SITE + "/tools/auction-calculator/";
const FUNCTIONS_BASE = Deno.env.get("SUPABASE_URL") + "/functions/v1";
const MANAGE_TTL_SEC = 14 * 86400; // 14-day signed manage link (pre-fills email; never grants direct session)
const TYPE_LABELS: Record<string, string> = {
  estate: "Estate sale",
  liquidation: "Business closure / liquidation",
  vehicles_equipment: "Vehicles & equipment",
  restaurant: "Restaurant & bakery",
  tools: "Tools & shop",
  other: "One-time auction",
};

function normSeller(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dp = toRad(lat2 - lat1), dl = toRad(lng2 - lng1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

function houseMatches(sub: any, house: any): string | null {
  if (sub.followed.has(house.id)) return "You follow this house";
  const p = sub.prefs;
  const states: string[] = Array.isArray(p.states) ? p.states : [];
  const chosen = (!states.length || (states.length === 3 && states.every((s: string) => ALL_STATES.has(s)))) ? [] : states;
  const hasLoc = !!(p.zip || p.lat != null);
  const radius = hasLoc ? p.radius_miles : null;
  const hasArea = chosen.length > 0 || hasLoc;
  if (!hasArea) return sub.followed.size === 0 ? "In the PNW directory" : null;
  if (chosen.length && !chosen.includes(house.state)) return null;
  if (radius != null) {
    if (p.lat == null || house.lat == null) return null;
    const dist = haversineMiles(p.lat, p.lng, house.lat, house.lng);
    if (dist > radius) return null;
    return `Within ${radius} mi of ${p.zip || "your area"} (${Math.round(dist)} mi)`;
  }
  return chosen.length ? `In ${house.state}` : "In your selected area";
}

function onetimeMatch(sub: any, a: any): string | null {
  const p = sub.prefs;
  if (!p.alert_onetime_nearby) return null;
  if (a.is_regular_house && !p.onetime_include_regular) return null;
  const states: string[] = Array.isArray(p.states) && p.states.length ? p.states : ["WA", "OR", "ID"];
  const hasRadius = p.lat != null && p.lng != null && p.radius_miles != null;
  let locReason = "";
  if (hasRadius) {
    if (a.lat == null || a.lng == null) return null;
    const dist = haversineMiles(p.lat, p.lng, a.lat, a.lng);
    if (dist > p.radius_miles) return null;
    locReason = `Within ${p.radius_miles} mi of ${p.zip || "your area"} (${Math.round(dist)} mi)`;
  } else {
    if (!states.includes(a.state)) return null;
    locReason = `In ${a.city ? a.city + ", " : ""}${a.state}`;
  }
  const types: string[] = Array.isArray(p.onetime_types) ? p.onetime_types : [];
  if (types.length && !types.includes(a.auction_type)) return null;
  const kws: string[] = Array.isArray(p.onetime_keywords) ? p.onetime_keywords : [];
  let kwReason = "";
  if (kws.length) {
    const hay = `${a.title} ${a.seller} ${a.description ?? ""}`.toLowerCase();
    const hit = kws.find((k) => k && hay.includes(k.toLowerCase()));
    if (!hit) return null;
    kwReason = `Matched keyword "${hit}"`;
  }
  const parts = [locReason, TYPE_LABELS[a.auction_type] ?? "One-time auction",
    a.is_regular_house ? "Regular auction house (included by your choice)" : "Seller is not a regular house in our directory"];
  if (kwReason) parts.push(kwReason);
  return parts.join(" · ");
}

async function makeFollowUrl(sid: string, hid: string): Promise<string> {
  const t = await hmacSign("follow:" + sid + ":" + hid);
  return `${FUNCTIONS_BASE}/follow-house?sid=${sid}&hid=${encodeURIComponent(hid)}&t=${t}`;
}

async function makeManageUrl(sid: string): Promise<string> {
  const exp = String(Math.floor(Date.now() / 1000) + MANAGE_TTL_SEC);
  const t = await hmacSign("manage:" + sid + ":" + exp);
  return `${FUNCTIONS_BASE}/email-manage?sid=${sid}&exp=${exp}&t=${t}`;
}

Deno.serve(async (req) => {
  if (!(await verifyCronAuth(req))) return new Response("Unauthorized", { status: 401 });
  const u = new URL(req.url);
  const mode = u.searchParams.get("mode") ?? "weekly";
  const dryRun = u.searchParams.get("dry_run") === "1";
  if (!["instant", "weekly", "monthly"].includes(mode)) return new Response("Bad mode", { status: 400 });

  const now = Date.now();
  const todayIso = new Date(now).toISOString().slice(0, 10);
  const in7Iso = new Date(now + 7 * 864e5).toISOString().slice(0, 10);
  const in14Iso = new Date(now + 14 * 864e5).toISOString().slice(0, 10);
  const sinceIso = new Date(now - (mode === "monthly" ? 31 : mode === "weekly" ? 8 : 2) * 864e5).toISOString();
  const lookbackSendsIso = new Date(now - 60 * 864e5).toISOString();

  const [subsRes, prefsRes, followsRes, housesRes, changesRes, upcomingRes, areaRes, sendsRes] = await Promise.all([
    admin.from("subscribers").select("id,email,status").eq("status", "confirmed"),
    admin.from("preferences").select("*"),
    admin.from("followed_houses").select("subscriber_id,house_id"),
    admin.from("auction_houses").select("*").eq("active", true),
    admin.from("change_log").select("*").not("verified_at", "is", null).gte("verified_at", sinceIso),
    admin.from("upcoming_auctions").select("*"),
    admin.from("area_auctions").select("*").or(`end_date.is.null,end_date.gte.${todayIso}`).order("end_date", { ascending: true, nullsFirst: false }),
    admin.from("sends").select("subscriber_id,kind,dedupe_key,change_ids,sent_at").gte("sent_at", lookbackSendsIso),
  ]);

  const housesById = new Map<string, any>();
  const houseIdByNormName = new Map<string, string>();
  for (const h of housesRes.data ?? []) {
    housesById.set(h.id, h);
    const full = normSeller(h.name);
    if (full) houseIdByNormName.set(full, h.id);
    const stripped = normSeller(String(h.name).replace(/\([^)]*\)/g, " "));
    if (stripped) houseIdByNormName.set(stripped, h.id);
  }
  const prefsBySub = new Map<string, any>();
  for (const p of prefsRes.data ?? []) prefsBySub.set(p.subscriber_id, p);
  const followsBySub = new Map<string, Set<string>>();
  for (const f of followsRes.data ?? []) {
    if (!followsBySub.has(f.subscriber_id)) followsBySub.set(f.subscriber_id, new Set());
    followsBySub.get(f.subscriber_id)!.add(f.house_id);
  }
  const sentToday = new Set<string>();
  const sentChangeIds = new Map<string, Set<string>>();
  for (const s of sendsRes.data ?? []) {
    if (s.kind !== "confirm" && s.sent_at && String(s.sent_at).slice(0, 10) === todayIso) {
      sentToday.add(s.subscriber_id);
    }
    if (Array.isArray(s.change_ids)) {
      if (!sentChangeIds.has(s.subscriber_id)) sentChangeIds.set(s.subscriber_id, new Set());
      const set = sentChangeIds.get(s.subscriber_id)!;
      for (const cid of s.change_ids) set.add(String(cid));
    }
  }

  const upcomingWindow = (upcomingRes.data ?? []).filter((a: any) =>
    housesById.has(a.house_id) && (a.summary_only || (a.end_date && a.end_date >= todayIso && a.end_date <= in14Iso))
  );
  const areaAuctions = areaRes.data ?? [];

  let sent = 0, skipped = 0, errors = 0;
  const previews: any[] = [];

  for (const row of subsRes.data ?? []) {
    const prefs = prefsBySub.get(row.id);
    if (!prefs) { skipped++; continue; }

    // At most ONE email per user per day across all alert modes.
    if (sentToday.has(row.id)) { skipped++; continue; }

    const isFrequencyMatch = prefs.frequency === mode;
    const isClosingSoonCheck = mode === "instant" && prefs.frequency !== "instant" && !!prefs.alert_onetime_nearby;
    if (!isFrequencyMatch && !isClosingSoonCheck) { skipped++; continue; }

    const sub = { id: row.id, email: row.email, prefs, followed: followsBySub.get(row.id) ?? new Set<string>() };
    const alreadySent = sentChangeIds.get(sub.id) ?? new Set<string>();
    const changeIdsToRecord: string[] = [];

    type Item = { section: string; title: string; detail: string; why: string; url: string; houseId?: string; followUrl?: string; specific?: string; closingSoon?: boolean };
    const items: Item[] = [];

    if (isFrequencyMatch) {
      for (const c of changesRes.data ?? []) {
        const cid = "change:" + c.id;
        if (alreadySent.has(cid)) continue;
        if (c.change_type === "premium_change" && !prefs.alert_premium_changes) continue;
        if (c.change_type === "new_house" && !prefs.alert_new_houses) continue;
        if (c.change_type === "new_content" && !prefs.alert_new_content) continue;
        if (c.house_id) {
          const h = housesById.get(c.house_id);
          if (!h) continue;
          const why = houseMatches(sub, h);
          if (!why) continue;
          changeIdsToRecord.push(cid);
          items.push({
            section: c.change_type === "premium_change" ? "Buyer's premium & fee changes" : "New auction houses",
            title: `${h.name} (${h.city}, ${h.state})`,
            detail: c.change_type === "premium_change"
              ? `${c.field ?? "Premium"}: ${c.old_value ?? "—"} → ${c.new_value ?? "—"}`
              : (c.title ?? "Added to the PNW directory"),
            why,
            url: c.url || h.website || (SITE + "/auction-houses/"),
            houseId: h.id,
            specific: c.change_type === "premium_change"
              ? (c.field && !/premium/i.test(c.field) ? "Auction fees changed at " : "Buyer's premium changed at ") + h.name
              : c.change_type === "new_house" ? "New PNW auction house: " + h.name : undefined,
          });
        } else if (c.change_type === "new_content") {
          changeIdsToRecord.push(cid);
          items.push({
            section: "New tools & guides",
            title: c.title ?? "New resource on ShippityShop",
            detail: c.new_value ?? "",
            why: "New site resource",
            url: c.url || SITE,
            specific: "New on ShippityShop Reselling Hub: " + (c.title ?? "new reseller tool or guide"),
          });
        }
      }

      if (mode !== "instant" && prefs.alert_weekly_digest) {
        for (const a of upcomingWindow) {
          const h = housesById.get(a.house_id);
          if (!h) continue;
          const why = houseMatches(sub, h);
          if (!why) continue;
          items.push({
            section: "Upcoming directory auctions (next 14 days)",
            title: `${h.name}: ${a.title}`,
            detail: [a.end_date ? `Closes ${a.end_date}` : "", a.premium_shown ? `Premium: ${a.premium_shown}` : ""].filter(Boolean).join(" · "),
            why,
            url: a.catalog_url,
            houseId: h.id,
          });
        }
      }
    }

    // One-time auctions near you (instant, digest, or closing-soon for digest users)
    let onetimeCount = 0;
    let sampleCity = "";
    if (prefs.alert_onetime_nearby) {
      for (const a of areaAuctions) {
        const oid = "onetime:" + a.id;
        if (alreadySent.has(oid)) continue;
        if (isClosingSoonCheck) {
          if (!a.end_date || a.end_date < todayIso || a.end_date > in7Iso) continue;
        }
        const why = onetimeMatch(sub, a);
        if (!why) continue;
        const closingSoon = !!(a.end_date && a.end_date <= in7Iso);
        changeIdsToRecord.push(oid);
        onetimeCount++;
        if (!sampleCity && a.city) sampleCity = a.city;
        const matchedHouseId = houseIdByNormName.get(normSeller(String(a.seller ?? "")));
        items.push({
          section: isClosingSoonCheck ? "One-time auctions closing soon" : "One-time auctions near you",
          title: `${a.seller}: ${a.title}`,
          detail: [
            closingSoon ? "CLOSING SOON" : "",
            a.city ? `${a.city}, ${a.state}` : a.state,
            a.end_date ? `Closes ${a.end_date}` : "",
            a.lot_count ? `${a.lot_count} lots` : "",
          ].filter(Boolean).join(" · "),
          why,
          url: a.catalog_url,
          houseId: matchedHouseId,
          closingSoon,
        });
      }
    }

    // Rule: no change, no email.
    if (items.length === 0) { skipped++; continue; }

    // Attach one-tap "Follow this house" HMAC links for any directory house not yet followed.
    const visibleItems = items.slice(0, 35);
    for (const it of visibleItems) {
      if (it.houseId && !sub.followed.has(it.houseId)) {
        it.followUrl = await makeFollowUrl(sub.id, it.houseId);
      }
    }

    const tok = await hmacToken(sub.id);
    const unsub = `${FUNCTIONS_BASE}/unsubscribe?sid=${sub.id}&t=${tok}`;
    const manage = await makeManageUrl(sub.id);

    let subjectBase: string;
    const placeLabel = prefs.zip ? `ZIP ${prefs.zip}` : (sampleCity || (Array.isArray(prefs.states) && prefs.states.length ? prefs.states.join("/") : "the PNW"));
    if (onetimeCount === items.length) {
      const noun = onetimeCount === 1 ? "one-time auction" : "one-time auctions";
      subjectBase = isClosingSoonCheck
        ? `${onetimeCount} ${noun} closing soon near ${placeLabel}`
        : `${onetimeCount} ${noun} near ${placeLabel}`;
    } else if (items.length === 1 && items[0].specific) {
      subjectBase = items[0].specific;
    } else if (mode === "weekly") {
      subjectBase = "Your weekly PNW auction digest";
    } else if (mode === "monthly") {
      subjectBase = "Your monthly PNW auction digest";
    } else {
      subjectBase = `New updates for your PNW auction houses (${items.length})`;
    }
    const subject = subjectBase.split(/\r?\n/).join(" ") + " – ShippityShop";

    // Group items by section
    const sections = new Map<string, Item[]>();
    for (const it of visibleItems) {
      if (!sections.has(it.section)) sections.set(it.section, []);
      sections.get(it.section)!.push(it);
    }

    const htmlSections = [...sections.entries()].map(([secTitle, list]) =>
      `<h3 style="margin:18px 0 8px;color:#002868;font-size:16px">${esc(secTitle)}</h3><ul style="padding-left:18px;margin:0">` +
      list.map((it) =>
        `<li style="margin:0 0 12px"><strong>${esc(it.title)}</strong>` +
        (it.detail ? `<br>${esc(it.detail)}` : "") +
        `<br><span style="font-size:12px;color:#5a6578">Why it matched: ${esc(it.why)}</span>` +
        `<br><a href="${esc(it.url)}">View details &rarr;</a>` +
        (it.followUrl ? ` &nbsp;&middot;&nbsp; <a href="${esc(it.followUrl)}" style="font-weight:700;color:#002868">Follow this house</a>` : "") +
        `</li>`
      ).join("") + "</ul>"
    ).join("");

    const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;line-height:1.5;color:#101828">` +
      `<h2 style="margin:0 0 8px;color:#002868">${esc(subjectBase)}</h2>` +
      htmlSections +
      `<p style="margin-top:18px"><a href="${CALC_URL}">Open the Auction Max-Bid Calculator</a> &middot; <a href="${SITE}/auction-houses/">Auction house map</a></p>` +
      `<hr><p style="font-size:12px;color:#5a6578">` +
      `<a href="${manage}">Manage my alerts</a> &middot; <a href="${unsub}">Unsubscribe</a><br>` +
      `Sent by ShippityShop Alerts (Shippity Shop LLC).<br>${esc(MAIL_ADDR)}<br>We never sell or share your email address.</p></div>`;

    const text = [...sections.entries()].map(([secTitle, list]) =>
      secTitle + "\n" + list.map((it) =>
        `- ${it.title}${it.detail ? " — " + it.detail : ""}\n  Why it matched: ${it.why}\n  ${it.url}` +
        (it.followUrl ? `\n  Follow this house: ${it.followUrl}` : "")
      ).join("\n")
    ).join("\n\n") + `\n\nManage my alerts: ${manage}\nUnsubscribe: ${unsub}\nShippity Shop LLC, ${MAIL_ADDR}`;

    if (dryRun) {
      sent++;
      previews.push({ subId: sub.id, subject, count: items.length, sections: [...sections.keys()], followLinks: visibleItems.filter((x) => !!x.followUrl).length });
      continue;
    }

    const sendKind = isClosingSoonCheck ? "closing_soon" : mode;
    const dedupeKey = `${sendKind}:${todayIso}`;
    try {
      const resp = await sendEmail(sub.email, subject, html, text, {
        "List-Unsubscribe": `<${unsub}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }, `alert-${sendKind}/${sub.id}-${todayIso}`);
      await admin.from("sends").upsert({
        subscriber_id: sub.id,
        kind: sendKind,
        dedupe_key: dedupeKey,
        change_ids: changeIdsToRecord,
        provider_message_id: resp?.id ?? null,
        status: "sent",
        sent_at: new Date().toISOString(),
      });
      sentToday.add(sub.id);
      sent++;
    } catch (e) {
      console.error("Send failed for", sub.id, String(e));
      errors++;
    }
  }

  return new Response(JSON.stringify({ ok: true, mode, dryRun, sent, skipped, errors, previews: dryRun ? previews : undefined }), {
    headers: { "Content-Type": "application/json" },
  });
});
