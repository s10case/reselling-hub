// POST /functions/v1/collect-upcoming?batch=0|1|all — weekly polite auction collector.
// Respects robots.txt (GovDeals excluded), uses UA ShippityShopAlerts/1.0, 3s delay per host.
import { admin, verifyCronAuth } from "../_shared/common.ts";

const UA = "ShippityShopAlerts/1.0 (+https://reselling.shippityshop.com)";
const MIN_DELAY_MS = 3000;

const SOURCES: [string, string, string][] = [
  ["mercury-auctions", "hibid", "https://hibid.com/company/60268/mercury-auctions"],
  ["home-bass-auctions", "hibid", "https://hibid.com/company/128127/home-bass-auctions"],
  ["washington-surplus-inc", "hibid", "https://hibid.com/company/88490/washington-surplus-inc"],
  ["affordable-thrifts-pnw", "hibid", "https://hibid.com/company/134890/affordable-thrifts-pnw"],
  ["auction-bosses", "hibid", "https://hibid.com/company/115943/auction-bosses"],
  ["randomstuf", "hibid", "https://hibid.com/company/139960/randomstuf"],
  ["washington-estate-liquidation", "hibid", "https://hibid.com/company/87073/washington-estate-liquidation"],
  ["island-auction", "hibid", "https://hibid.com/company/118150/island-auction"],
  ["seattle-auction-company", "hibid", "https://hibid.com/company/150179/seattle-auction-company"],
  ["meridian-equipment-inc", "hibid", "https://hibid.com/company/87443/meridian-equipment-inc"],
  ["the-expediter-llc", "hibid", "https://hibid.com/company/137869/the-expediter-llc"],
  ["big-al-s-auction", "hibid", "https://hibid.com/company/80147/big-als-auction"],
  ["nw-auction-block", "hibid", "https://hibid.com/company/123684/nw-auction-block"],
  ["auctioning-usa-llc", "hibid", "https://hibid.com/company/141945/auctioning-usa-llc"],
  ["ctm-unlimited-auctions", "hibid", "https://hibid.com/company/46744/ctm-unlimited-auctions"],
  ["atx-auctions-portland", "hibid", "https://hibid.com/company/148249/atx-auctions-portland"],
  ["pdx-furnish", "hibid", "https://hibid.com/company/150772/pdx-furnish"],
  ["wilbur-auction", "hibid", "https://hibid.com/company/83373/wilbur-auction"],
  ["bid-win-auction", "hibid", "https://hibid.com/company/92197/bid-win-auction"],
  ["buyer-s-market-inc-dba-gcas", "hibid", "https://hibid.com/company/89654/buyers-market-inc--dba-gcas"],
  ["maniac-mark-s", "hibid", "https://hibid.com/company/86692/maniac-marks"],
  ["moore-auctioneering-llc", "hibid", "https://hibid.com/company/148337/moore-auctioneering-llc-"],
  ["prairiewind-liquidators", "hibid", "https://hibid.com/company/101138/prairiewind-liquidators"],
  ["antique-finder-services-inc", "hibid", "https://hibid.com/company/86407/antique-finder-services-inc"],
  ["consign-online-llc", "hibid", "https://hibid.com/company/103197/consign-online-llc"],
  ["auction-depot", "hibid", "https://hibid.com/company/79757/auction-depot"],
  ["atx-auctions-idaho-falls", "hibid", "https://hibid.com/company/128109/atx-auctions-idaho-falls"],
  ["bighorn-auction-co", "hibid", "https://hibid.com/company/65848/bighorn-auction-co-"],
  ["idaho-auction-barn", "hibid", "https://hibid.com/company/59421/idaho-auction-barn"],
  ["rock-creek-auction-co", "hibid", "https://hibid.com/company/87408/rock-creek-auction-co-"],
  ["treasure-valley-auction", "hibid", "https://hibid.com/company/63504/treasure-valley-auction"],
  ["rod-fivecoat-auctions", "hibid", "https://hibid.com/company/79492/rod-fivecoat-auctions"],
  ["one-more-time-live-auctions", "hibid", "https://hibid.com/company/148257/one-more-time-live-auctions"],
  ["just-average-goods", "proxibid", "https://www.proxibid.com/Just-Average-Goods/auction-house/10371"],
  ["commercial-industrial-auctioneers", "proxibid", "https://www.proxibid.com/Commercial-Industrial-Auctioneers/auction-house/2327"],
  ["ehli-auctions-ehli-industrial-llc", "cyberauctions", "https://cyberauctions.com/Auctions.php"],
  ["state-of-oregon-surplus-property-program", "publicsurplus", "https://www.publicsurplus.com/sms/state,or/browse/home"],
  ["state-of-idaho-surplus-property", "publicsurplus", "https://www.publicsurplus.com/sms/state,id/browse/home"],
];

const robotsCache = new Map<string, string[] | "refused" | "allow">();
const lastHit = new Map<string, number>();

async function checkRobots(u: URL): Promise<boolean> {
  if (u.hostname.includes("govdeals.com")) return false;
  let rules = robotsCache.get(u.hostname);
  if (!rules) {
    try {
      const r = await fetch(`${u.protocol}//${u.hostname}/robots.txt`, { headers: { "User-Agent": UA } });
      if (r.status === 401 || r.status === 403) {
        rules = "refused";
      } else if (!r.ok) {
        rules = "allow";
      } else {
        const txt = await r.text();
        const disallows: string[] = [];
        let active = false;
        for (const raw of txt.split(/\r?\n/)) {
          const line = raw.split("#")[0].trim();
          if (!line) continue;
          const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
          if (!m) continue;
          const k = m[1].toLowerCase(), v = m[2].trim();
          if (k === "user-agent") active = (v === "*" || v.toLowerCase() === "shippityshopalerts");
          else if (active && k === "disallow" && v) disallows.push(v);
        }
        rules = disallows;
      }
    } catch {
      rules = "refused";
    }
    robotsCache.set(u.hostname, rules);
  }
  if (rules === "refused") return false;
  if (rules === "allow") return true;
  return !rules.some((d) => u.pathname.startsWith(d));
}

async function politeFetch(url: string): Promise<{ status: string; html: string }> {
  const u = new URL(url);
  if (!(await checkRobots(u))) return { status: "robots_disallowed", html: "" };
  const prev = lastHit.get(u.hostname) ?? 0;
  const wait = MIN_DELAY_MS - (Date.now() - prev);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(u.hostname, Date.now());
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml" } });
    if (!r.ok) return { status: "http_" + r.status, html: "" };
    const html = await r.text();
    if (html.slice(0, 2000).includes("Just a moment...")) return { status: "challenge", html: "" };
    return { status: "ok", html };
  } catch {
    return { status: "fetch_error", html: "" };
  }
}

function parseIsoDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = String(s).match(/(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const mdy = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mdy) return `${mdy[3]}-${mdy[1].padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
  return null;
}

function parseHibid(html: string): any[] {
  const m = html.match(/<script[^>]*(?:id="hibid-state"|id="ng-state")[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  try {
    const state = JSON.parse(m[1]);
    const out: any[] = [];
    const walk = (node: any) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      if (typeof node.eventName === "string" && node.id) {
        const end = parseIsoDate(node.bidCloseDateTime || node.bidCloseDate || node.closeDate);
        const start = parseIsoDate(node.bidOpenDateTime || node.bidOpenDate || node.openDate);
        out.push({
          external_id: String(node.id),
          title: node.eventName.trim(),
          start_date: start,
          end_date: end,
          catalog_url: `https://hibid.com/catalog/${node.id}`,
          premium_shown: node.buyerPremium ? String(node.buyerPremium) : null,
          location: [node.eventCity, node.eventState].filter(Boolean).join(", ") || null,
          summary_only: false,
        });
      }
      for (const v of Object.values(node)) walk(v);
    };
    walk(state);
    const seen = new Set<string>();
    return out.filter((a) => {
      const k = a.catalog_url + "|" + a.title;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  } catch {
    return [];
  }
}

function parseProxibid(html: string, baseUrl: string): any[] {
  const out: any[] = [];
  const re = /href="(\/[^"]*event-catalog\/(\d+)[^"]*)"[^>]*>([^<]{4,140})</gi;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = re.exec(html)) !== null) {
    const url = new URL(m[1], baseUrl).toString();
    const title = m[3].replace(/\s+/g, " ").trim();
    if (!title || seen.has(url)) continue;
    seen.add(url);
    out.push({ external_id: m[2], title, start_date: null, end_date: null, catalog_url: url, premium_shown: null, location: null, summary_only: false });
  }
  return out;
}

const CYBER_MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function decodeHtml(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

// Same text split as the earlier Python collector, so titles stay stable for upserts.
function cyberText(html: string): string {
  let s = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
  s = decodeHtml(s.replace(/<[^>]+>/g, "\n"));
  return s.replace(/\n\s*\n+/g, "\n");
}

function parseCyberauctions(html: string, baseUrl: string): any[] {
  const t = cyberText(html);
  const blocks = t.split("Auction Name:").slice(1);
  const now = new Date();
  const yearNow = now.getUTCFullYear();
  const monthNow = now.getUTCMonth() + 1;
  const out: any[] = [];
  const seen = new Set<string>();
  for (const b of blocks) {
    const lines = b.split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
    let title = lines.length && lines[0].endsWith(":") ? lines.slice(0, 2).join(" ") : (lines[0] ?? "");
    title = title.replace(/:$/, "").trim();
    if (!title || seen.has(title)) continue;
    const m = b.match(/Auction Closing Date and Time:\s*\n?\s*([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/i);
    let end: string | null = null;
    if (m && CYBER_MONTHS[m[1].toLowerCase()]) {
      const mo = CYBER_MONTHS[m[1].toLowerCase()];
      const yr = m[3] ? Number(m[3]) : yearNow + (mo < monthNow - 6 ? 1 : 0);
      const day = Number(m[2]);
      if (day >= 1 && day <= 31) end = `${yr}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    if (!end) continue;
    seen.add(title);
    const prem = b.match(/Buyers Premium\s*(\d{1,2}(?:\.\d+)?%)/i);
    out.push({
      external_id: null,
      title,
      start_date: null,
      end_date: end,
      catalog_url: baseUrl,
      premium_shown: prem ? prem[1] : null,
      location: null,
      summary_only: false,
    });
  }
  return out;
}

function parsePublicSurplus(html: string, baseUrl: string, houseId: string): any[] {
  const m = html.match(/(\d[\d,]*)\s+(?:active|open)?\s*auctions?/i);
  const count = m ? m[1] : "Active";
  const st = houseId.includes("oregon") ? "Oregon" : "Idaho";
  return [{
    external_id: null,
    title: `${count} active surplus lots (State of ${st})`,
    start_date: null,
    end_date: null,
    catalog_url: baseUrl,
    premium_shown: null,
    location: st,
    summary_only: true,
  }];
}

Deno.serve(async (req) => {
  if (!(await verifyCronAuth(req))) return new Response("Unauthorized", { status: 401 });
  const u = new URL(req.url);
  const batch = u.searchParams.get("batch") ?? "all";
  const mid = Math.ceil(SOURCES.length / 2);
  const slice = batch === "0" ? SOURCES.slice(0, mid) : batch === "1" ? SOURCES.slice(mid) : SOURCES;

  const summary: any[] = [];
  let upserted = 0;
  const platHealth: Record<string, { checked: number; items: number; ok: number; robots: number; http_err: number; challenge: number }> = {};
  const ensurePlat = (p: string) => platHealth[p] ??= { checked: 0, items: 0, ok: 0, robots: 0, http_err: 0, challenge: 0 };

  for (const [houseId, platform, url] of slice) {
    const ph = ensurePlat(platform);
    ph.checked++;
    const res = await politeFetch(url);
    if (res.status !== "ok") {
      if (res.status === "robots_disallowed") ph.robots++;
      else if (res.status === "challenge") ph.challenge++;
      else ph.http_err++;
      summary.push({ house_id: houseId, status: res.status, found: 0 });
      continue;
    }
    ph.ok++;
    let items: any[] = [];
    if (platform === "hibid") items = parseHibid(res.html);
    else if (platform === "proxibid") items = parseProxibid(res.html, url);
    else if (platform === "publicsurplus") items = parsePublicSurplus(res.html, url, houseId);
    else if (platform === "cyberauctions") items = parseCyberauctions(res.html, url);

    if (items.length > 0) {
      const rows = items.map((a) => ({
        house_id: houseId,
        platform,
        external_id: a.external_id ?? null,
        title: a.title,
        start_date: a.start_date ?? null,
        end_date: a.end_date ?? null,
        catalog_url: a.catalog_url,
        premium_shown: a.premium_shown ?? null,
        location: a.location ?? null,
        summary_only: !!a.summary_only,
        collected_at: new Date().toISOString(),
      }));
      const { error } = await admin.from("upcoming_auctions").upsert(rows, { onConflict: "house_id,catalog_url,title" });
      if (!error) upserted += rows.length;
    }
    ph.items += items.length;
    summary.push({ house_id: houseId, status: "ok", found: items.length });
  }
  const healthRows = Object.entries(platHealth).map(([platform, h]) => ({
    job_name: "collect-upcoming",
    platform,
    run_at: new Date().toISOString(),
    houses_checked: h.checked,
    items_found: h.items,
    ok_count: h.ok,
    robots_count: h.robots,
    http_error_count: h.http_err,
    challenge_count: h.challenge,
    notes: "batch=" + batch,
  }));
  if (healthRows.length) await admin.from("collector_health").insert(healthRows);

  return new Response(JSON.stringify({ ok: true, batch, checked: slice.length, upserted, summary }), {
    headers: { "Content-Type": "application/json" },
  });
});
