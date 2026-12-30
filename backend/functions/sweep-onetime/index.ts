// POST /functions/v1/sweep-onetime — daily PNW one-time & area auction sweep.
// Respects robots.txt, uses UA ShippityShopAlerts/1.0, polite 3s delay per host.
// Sources: HiBid WA/OR/ID state search (hibid-state Apollo JSON), Grafe Auction (__NUXT_DATA__), James G. Murphy Co.
import { admin, verifyCronAuth } from "../_shared/common.ts";

const UA = "ShippityShopAlerts/1.0 (+https://reselling.shippityshop.com)";
const MIN_DELAY_MS = 3000;

const PNW_CITIES: Record<string, [number, number]> = {
  "seattle,wa": [47.6062, -122.3321], "tacoma,wa": [47.2529, -122.4443], "spokane,wa": [47.6588, -117.4260],
  "vancouver,wa": [45.6387, -122.6615], "bellevue,wa": [47.6101, -122.2015], "kent,wa": [47.3809, -122.2348],
  "everett,wa": [47.9790, -122.2021], "renton,wa": [47.4829, -122.2171], "federal way,wa": [47.3223, -122.3126],
  "spokane valley,wa": [47.6732, -117.2394], "yakima,wa": [46.6021, -120.5059], "bellingham,wa": [48.7519, -122.4787],
  "olympia,wa": [47.0379, -122.9007], "kennewick,wa": [46.2112, -119.1372], "auburn,wa": [47.3073, -122.2285],
  "puyallup,wa": [47.1854, -122.2929], "sumner,wa": [47.2032, -122.2404], "aberdeen,wa": [46.9754, -123.8157],
  "portland,or": [45.5152, -122.6784], "salem,or": [44.9429, -123.0351], "eugene,or": [44.0521, -123.0868],
  "gresham,or": [45.4983, -122.4310], "hillsboro,or": [45.5229, -122.9898], "beaverton,or": [45.4871, -122.8037],
  "bend,or": [44.0582, -121.3153], "medford,or": [42.3265, -122.8756], "milwaukie,or": [45.4465, -122.6393],
  "boise,id": [43.6150, -116.2023], "meridian,id": [43.6121, -116.3915], "nampa,id": [43.5407, -116.5635],
  "idaho falls,id": [43.4917, -112.0339], "pocatello,id": [42.8713, -112.4455], "caldwell,id": [43.6629, -116.6874],
  "coeur d'alene,id": [47.6777, -116.7805], "twin falls,id": [42.5558, -114.4701], "jerome,id": [42.7241, -114.5186],
};

const robotsCache = new Map<string, string[] | "refused" | "allow">();
const lastHit = new Map<string, number>();

async function checkRobots(u: URL): Promise<boolean> {
  if (u.hostname.includes("govdeals.com")) return false;
  const robotsHost = u.hostname.endsWith(".hibid.com") ? "hibid.com" : u.hostname;
  let rules = robotsCache.get(robotsHost);
  if (!rules) {
    try {
      const r = await fetch(`${u.protocol}//${robotsHost}/robots.txt`, { headers: { "User-Agent": UA } });
      if (r.status === 401 || r.status === 403) rules = "refused";
      else if (!r.ok) rules = "allow";
      else {
        const txt = await r.text();
        const disallows: string[] = [];
        let active = false;
        for (const raw of txt.split(/\r?\n/)) {
          const line = raw.split("#")[0].trim();
          if (!line) continue;
          const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
          if (!m) continue;
          const k = m[1].toLowerCase(), v = m[2].trim();
          if (k === "user-agent") active = (v === "*" || v.toLowerCase().includes("shippityshopalerts"));
          else if (active && k === "disallow" && v) disallows.push(v);
        }
        rules = disallows;
      }
    } catch {
      rules = "refused";
    }
    robotsCache.set(robotsHost, rules);
  }
  if (rules === "refused") return false;
  if (rules === "allow") return true;
  return !rules.some((d) => !d.includes("*") && u.pathname.startsWith(d));
}

async function politeFetch(url: string): Promise<{ status: "ok" | "robots" | "http_error" | "challenge"; code?: number; html: string }> {
  const u = new URL(url);
  if (!(await checkRobots(u))) return { status: "robots", html: "" };
  const hostKey = u.hostname.endsWith(".hibid.com") ? "hibid.com" : u.hostname;
  const prev = lastHit.get(hostKey) ?? 0;
  const wait = MIN_DELAY_MS - (Date.now() - prev);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(hostKey, Date.now());
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml" } });
    if (!r.ok) return { status: "http_error", code: r.status, html: "" };
    const html = await r.text();
    if (html.slice(0, 2000).includes("Just a moment...")) return { status: "challenge", html: "" };
    return { status: "ok", code: r.status, html };
  } catch {
    return { status: "http_error", html: "" };
  }
}

function parseIsoDate(s: unknown): string | null {
  if (!s) return null;
  const str = String(s);
  const iso = str.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const mdy = str.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mdy) return `${mdy[3]}-${mdy[1].padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
  return null;
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function parseMonthDay(s: string): string | null {
  const m = s.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,?\s*(\d{4}))?/i);
  if (!m) return null;
  const mo = MONTHS[m[1].toLowerCase()];
  const day = Number(m[2]);
  const now = new Date();
  let yr = m[3] ? Number(m[3]) : now.getUTCFullYear();
  if (!m[3] && mo < now.getUTCMonth() + 1 - 1) yr += 1;
  return `${yr}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function inferType(title: string, desc: string, seller: string): string {
  const t = (title + " " + desc + " " + seller).toLowerCase();
  if (/\b(restaurant|bakery|cafe|kitchen|brewery|pizza|bar\s+equipment|convection\s+oven|hobart|espresso|catering|deli)\b/.test(t)) return "restaurant";
  if (/\b(estate|downsizing|moving\s+sale|antique|collectible|household|living\s+estate|probate)\b/.test(t)) return "estate";
  if (/\b(closing|closure|liquidation|bankruptcy|seizure|surplus|retiring|retirement|business\s+closure|store\s+closing|going\s+out\s+of\s+business|overstock|pallets|returns|closed\s+)\b/.test(t)) return "liquidation";
  if (/\b(vehicle|truck|car|auto|trailer|tractor|excavator|forklift|heavy\s+equipment|skid\s+steer|machinery|sawmill|boat|rv|motorcycle|fleet)\b/.test(t)) return "vehicles_equipment";
  if (/\b(tool|tools|woodworking|machine\s+shop|cnc|welder|dewalt|milwaukee|snap-?on|hardware|shop\s+equipment|contractor)\b/.test(t)) return "tools";
  return "other";
}

function cleanZip(z: unknown): string | null {
  if (!z) return null;
  const m = String(z).match(/\b(\d{5})\b/);
  return m ? m[1] : null;
}

function normState(s: unknown): "WA" | "OR" | "ID" | null {
  if (!s) return null;
  const up = String(s).trim().toUpperCase().replace(/^US-/, "");
  if (up === "WA" || up === "WASHINGTON") return "WA";
  if (up === "OR" || up === "OREGON") return "OR";
  if (up === "ID" || up === "IDAHO") return "ID";
  return null;
}

function zipState(zip: string): "WA" | "OR" | "ID" | null {
  if (!/^\d{5}$/.test(zip)) return null;
  const p = Number(zip.slice(0, 3));
  if (p >= 832 && p <= 838) return "ID";
  if (p >= 970 && p <= 979) return "OR";
  if ((p >= 980 && p <= 986) || (p >= 988 && p <= 994)) return "WA";
  return null;
}

// The state must explicitly identify WA, OR or ID. A supplied ZIP must agree with it.
function pnwState(rawState: unknown, rawZip: unknown): "WA" | "OR" | "ID" | null {
  const state = normState(rawState);
  if (!state) return null;
  if (rawZip == null || String(rawZip).trim() === "") return state;
  const m = String(rawZip).trim().match(/^(\d{5})(?:-\d{4})?$/);
  return m && zipState(m[1]) === state ? state : null;
}

const skippedOutOfArea = new WeakMap<RawAuction[], number>();

type RawAuction = {
  source: "hibid_area" | "grafe" | "murphy";
  external_id: string | null;
  dedupe_key: string;
  seller: string;
  title: string;
  auction_type: string;
  start_date: string | null;
  end_date: string | null;
  city: string | null;
  state: "WA" | "OR" | "ID";
  zip: string | null;
  catalog_url: string;
  description: string | null;
  lot_count: number | null;
};

function parseHibidStateHtml(html: string): RawAuction[] {
  const m = html.match(/<script[^>]*id="hibid-state"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  try {
    const parsed = JSON.parse(m[1]);
    const st = parsed["apollo.state"] || parsed;
    const auctioneers: Record<string, any> = {};
    const out: RawAuction[] = [];
    for (const [k, v] of Object.entries(st)) {
      if (k.startsWith("Auctioneer:") && v && typeof v === "object") auctioneers[k] = v;
    }
    for (const [k, v] of Object.entries(st)) {
      if (!k.startsWith("Auction:") || !v || typeof v !== "object") continue;
      const a: any = v;
      if (!a.id || !a.eventName) continue;
      const state = pnwState(a.eventState, a.eventZip);
      // Keep a marker for skipped listings so pagination still sees the full page size.
      if (!state) { skippedOutOfArea.set(out, (skippedOutOfArea.get(out) ?? 0) + 1); continue; }
      const ref = a.auctioneer?.__ref;
      const seller = String((ref && auctioneers[ref]?.name) || a.auctioneer?.name || "HiBid Auctioneer").trim();
      const title = String(a.eventName).trim();
      const desc = a.description ? String(a.description).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400) : null;
      out.push({
        source: "hibid_area",
        external_id: String(a.id),
        dedupe_key: "hibid:" + String(a.id),
        seller,
        title,
        auction_type: inferType(title, desc ?? "", seller),
        start_date: parseIsoDate(a.bidOpenDateTime || a.eventDateBegin),
        end_date: parseIsoDate(a.bidCloseDateTime || a.eventDateEnd),
        city: a.eventCity ? String(a.eventCity).trim() : null,
        state,
        zip: cleanZip(a.eventZip),
        catalog_url: `https://hibid.com/catalog/${a.id}`,
        description: desc,
        lot_count: typeof a.lotCount === "number" ? a.lotCount : null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function parseGrafeHtml(html: string): RawAuction[] {
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  try {
    const arr = JSON.parse(m[1]);
    const resolve = (idx: any, depth = 0): any => {
      if (depth > 6 || typeof idx !== "number" || idx < 0 || idx >= arr.length) return idx;
      const v = arr[idx];
      if (Array.isArray(v)) {
        if (v[0] === "Reactive" || v[0] === "ShallowReactive" || v[0] === "Ref") return resolve(v[1], depth + 1);
        return v.map((x) => resolve(x, depth + 1));
      }
      if (v && typeof v === "object") {
        const o: any = {};
        for (const [k, val] of Object.entries(v)) o[k] = resolve(val, depth + 1);
        return o;
      }
      return v;
    };
    const out: RawAuction[] = [];
    for (let i = 0; i < arr.length; i++) {
      const x = arr[i];
      if (!x || typeof x !== "object" || Array.isArray(x) || !("slug" in x) || !("address" in x) || !("start_date" in x)) continue;
      const ev = resolve(i);
      const state = pnwState(ev.address?.iso_state || ev.address?.state, ev.address?.zip);
      if (!state || (ev.address?.iso_state && ev.address?.state && normState(ev.address.state) !== state)) continue;
      const slug = String(ev.slug || "");
      if (!slug) continue;
      const title = String(ev.name || slug).trim();
      const desc = ev.introtext ? String(ev.introtext).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400) : null;
      const startDate = parseIsoDate(ev.start_date);
      out.push({
        source: "grafe",
        external_id: String(ev.id || slug),
        dedupe_key: "grafe:" + slug,
        seller: "Grafe Auction",
        title,
        auction_type: inferType(title, desc ?? "", "Grafe Auction"),
        start_date: startDate,
        end_date: parseIsoDate(ev.end_date) ?? startDate,
        city: ev.address?.city ? String(ev.address.city).trim() : null,
        state,
        zip: cleanZip(ev.address?.zip),
        catalog_url: `https://www.grafeauction.com/event/${slug}`,
        description: desc,
        lot_count: null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
}

function parseMurphyHtml(html: string): RawAuction[] {
  const out: RawAuction[] = [];
  const cards = html.split(/<div class="auction-card\b/i).slice(1);
  for (const card of cards) {
    const linkM = card.match(/href="(\/Auction\/Details\/(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkM) continue;
    const id = linkM[2];
    const title = stripTags(linkM[3]);
    const subM = card.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i);
    const subtitle = subM ? stripTags(subM[1]) : "";
    const datesM = card.match(/id="[^"]*_dates"[^>]*>([\s\S]*?)<\/p>/i);
    const datesTxt = datesM ? stripTags(datesM[1]) : "";
    const startPart = datesTxt.match(/Start Date:([^E]*)/i)?.[1] ?? "";
    const endPart = datesTxt.match(/End Date:([^P]*)/i)?.[1] ?? datesTxt;
    const startDate = parseMonthDay(startPart);
    const endDate = parseMonthDay(endPart) ?? startDate;
    const locM = card.match(/Location:\s*<br\s*\/?>([\s\S]*?)<\/p>/i);
    const locTxt = locM ? stripTags(locM[1]) : "";
    const csz = locTxt.match(/(?:^|,)\s*[^,]*?,\s*(WA|OR|ID|Washington|Oregon|Idaho)(?=[\s,]|$)(?:[ ,]+(\d{5})(?:-\d{4})?)?(?![A-Za-z])(?=\s*(?:$|,|&|>|Map\b)|\s+(?:USA|United States)\b)/i);
    // Use only the ZIP written beside the state; street numbers can also have five digits.
    const zip = csz?.[2] ?? null;
    const state = pnwState(csz?.[1], zip);
    if (!state) continue;
    const beforeState = locTxt.slice(0, locTxt.search(/,\s*(?:WA|OR|ID|Washington|Oregon|Idaho)\b/i));
    const city = beforeState.split(",").pop()?.trim() || null;
    out.push({
      source: "murphy",
      external_id: id,
      dedupe_key: "murphy:" + id,
      seller: "James G. Murphy Co.",
      title: subtitle ? `${title} — ${subtitle}` : title,
      auction_type: inferType(title, subtitle, "James G. Murphy Co."),
      start_date: startDate,
      end_date: endDate,
      city,
      state,
      zip,
      catalog_url: `https://murphyauction.com/Auction/Details/${id}`,
      description: [subtitle, locTxt].filter(Boolean).join(" · ").slice(0, 400) || null,
      lot_count: null,
    });
  }
  return out;
}

Deno.serve(async (req) => {
  if (!(await verifyCronAuth(req))) return new Response("Unauthorized", { status: 401 });

  const allItems: RawAuction[] = [];
  const health: Record<string, { checked: number; items: number; ok: number; robots: number; http_err: number; challenge: number; notes: string[] }> = {
    hibid_area: { checked: 0, items: 0, ok: 0, robots: 0, http_err: 0, challenge: 0, notes: [] },
    grafe:      { checked: 0, items: 0, ok: 0, robots: 0, http_err: 0, challenge: 0, notes: [] },
    murphy:     { checked: 0, items: 0, ok: 0, robots: 0, http_err: 0, challenge: 0, notes: [] },
  };

  // 1. HiBid WA, OR, ID state search (up to 3 pages per state when 25 results are returned)
  const hibidStates: ["WA" | "OR" | "ID", string][] = [
    ["WA", "https://washington.hibid.com/auctions"],
    ["OR", "https://oregon.hibid.com/auctions"],
    ["ID", "https://idaho.hibid.com/auctions"],
  ];
  const seenHibid = new Set<string>();
  for (const [st, baseUrl] of hibidStates) {
    for (let page = 1; page <= 3; page++) {
      const url = page === 1 ? baseUrl : `${baseUrl}?apage=${page}`;
      health.hibid_area.checked++;
      const r = await politeFetch(url);
      if (r.status === "robots") { health.hibid_area.robots++; break; }
      if (r.status === "challenge") { health.hibid_area.challenge++; break; }
      if (r.status === "http_error") { health.hibid_area.http_err++; break; }
      health.hibid_area.ok++;
      const parsed = parseHibidStateHtml(r.html);
      let added = 0;
      for (const item of parsed) {
        if (seenHibid.has(item.dedupe_key)) continue;
        seenHibid.add(item.dedupe_key);
        allItems.push(item);
        health.hibid_area.items++;
        added++;
      }
      const skipped = skippedOutOfArea.get(parsed) ?? 0;
      if (parsed.length + skipped < 25 || (added === 0 && skipped === 0)) break;
    }
  }

  // 2. Grafe Auction
  health.grafe.checked++;
  const gr = await politeFetch("https://www.grafeauction.com/events");
  if (gr.status === "ok") {
    health.grafe.ok++;
    const items = parseGrafeHtml(gr.html);
    allItems.push(...items);
    health.grafe.items += items.length;
  } else if (gr.status === "robots") health.grafe.robots++;
  else if (gr.status === "challenge") health.grafe.challenge++;
  else health.grafe.http_err++;

  // 3. James G. Murphy Co.
  health.murphy.checked++;
  const mr = await politeFetch("https://murphyauction.com/auction/list");
  if (mr.status === "ok") {
    health.murphy.ok++;
    const items = parseMurphyHtml(mr.html);
    allItems.push(...items);
    health.murphy.items += items.length;
  } else if (mr.status === "robots") health.murphy.robots++;
  else if (mr.status === "challenge") health.murphy.challenge++;
  else health.murphy.http_err++;

  // Geocode via zip_centroids (single batch query) + PNW city fallback
  const zips = [...new Set(allItems.map((a) => a.zip).filter((z): z is string => !!z))];
  const zipMap = new Map<string, [number, number]>();
  if (zips.length) {
    const { data } = await admin.from("zip_centroids").select("zip,lat,lng").in("zip", zips);
    for (const row of data ?? []) zipMap.set(row.zip, [row.lat, row.lng]);
  }

  // Cross-source dedupe by normalized (seller, title) + catalog_url
  const seenKeys = new Set<string>();
  const rows = [];
  const nowIso = new Date().toISOString();
  for (const a of allItems) {
    if (!pnwState(a.state, a.zip)) continue;
    const crossKey = (a.seller + "|" + a.title).toLowerCase().replace(/[^a-z0-9|]/g, "");
    if (seenKeys.has(a.dedupe_key) || seenKeys.has(crossKey)) continue;
    seenKeys.add(a.dedupe_key);
    seenKeys.add(crossKey);
    let coords = a.zip ? zipMap.get(a.zip) : undefined;
    if (!coords && a.city) coords = PNW_CITIES[`${a.city.toLowerCase()},${a.state.toLowerCase()}`];
    rows.push({
      source: a.source,
      external_id: a.external_id,
      dedupe_key: a.dedupe_key,
      seller: a.seller,
      title: a.title,
      auction_type: a.auction_type,
      start_date: a.start_date,
      end_date: a.end_date,
      city: a.city,
      state: a.state,
      zip: a.zip,
      lat: coords ? coords[0] : null,
      lng: coords ? coords[1] : null,
      catalog_url: a.catalog_url,
      description: a.description,
      lot_count: a.lot_count,
      last_seen_at: nowIso,
    });
  }

  let upserted = 0;
  if (rows.length) {
    const { error } = await admin.from("area_auctions").upsert(rows, { onConflict: "dedupe_key" });
    if (!error) upserted = rows.length;
    else console.error("area_auctions upsert error", error.message);
  }

  // Write collector_health row per platform
  const healthRows = Object.entries(health).map(([platform, h]) => ({
    job_name: "sweep-onetime",
    platform,
    run_at: nowIso,
    houses_checked: h.checked,
    items_found: h.items,
    ok_count: h.ok,
    robots_count: h.robots,
    http_error_count: h.http_err,
    challenge_count: h.challenge,
    notes: h.notes.join("; ") || null,
  }));
  await admin.from("collector_health").insert(healthRows);

  const byState: Record<string, number> = { WA: 0, OR: 0, ID: 0 };
  for (const r of rows) byState[r.state] = (byState[r.state] || 0) + 1;

  return new Response(JSON.stringify({ ok: true, upserted, byState, health }), {
    headers: { "Content-Type": "application/json" },
  });
});
