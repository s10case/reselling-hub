// POST /functions/v1/subscribe — retired in favor of account-first passwordless sign-in (start-signin + RLS).
import { cors, json } from "../_shared/common.ts";

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  return json(req, { error: "Please sign in with your email first to save alert settings." }, 410);
});
