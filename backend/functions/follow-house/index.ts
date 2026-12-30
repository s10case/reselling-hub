// GET /functions/v1/follow-house?sid=...&hid=...&t=... — one-tap follow from alert emails.
import { admin, hmacSign, timingSafeEq, SITE } from "../_shared/common.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function redirect(params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  return new Response(null, {
    status: 303,
    headers: {
      "Location": SITE + "/alerts/followed/" + (qs ? "?" + qs : ""),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const sid = u.searchParams.get("sid") ?? "";
  const hid = u.searchParams.get("hid") ?? "";
  const t = u.searchParams.get("t") ?? "";

  if (!UUID_RE.test(sid) || !hid || !t || !timingSafeEq(t, await hmacSign("follow:" + sid + ":" + hid))) {
    return redirect({ status: "invalid" });
  }

  const [subRes, houseRes] = await Promise.all([
    admin.from("subscribers").select("id,status").eq("id", sid).maybeSingle(),
    admin.from("auction_houses").select("id,name").eq("id", hid).maybeSingle(),
  ]);

  if (subRes.error || houseRes.error) {
    console.error("follow-house lookup failed:", subRes.error?.message, houseRes.error?.message);
    return redirect({ status: "error" });
  }
  if (!subRes.data || !houseRes.data) {
    return redirect({ status: "invalid" });
  }
  if (subRes.data.status === "unsubscribed") {
    return redirect({ status: "unsubscribed", name: houseRes.data.name });
  }

  const { error } = await admin.from("followed_houses").upsert(
    { subscriber_id: sid, house_id: hid },
    { onConflict: "subscriber_id,house_id", ignoreDuplicates: true },
  );
  if (error) {
    console.error("follow-house upsert failed:", error.message);
    return redirect({ status: "error" });
  }

  return redirect({ house: hid, name: houseRes.data.name });
});
