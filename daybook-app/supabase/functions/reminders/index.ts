// Daybook reminders: sends web push notifications for due tasks.
// Deploy as an Edge Function named "reminders" with "Verify JWT" turned OFF.
//   ?action=key   GET   -> { publicKey }  (VAPID key the app subscribes with)
//   ?action=send  POST  -> sends every due reminder (called each minute by pg_cron)
//   ?action=test  POST  -> sends a test push to the signed-in user's devices
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const CONTACT = Deno.env.get("PUSH_CONTACT") ?? "mailto:daybook-reminders@example.com";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Keys = { public_key: string; private_key: string };
let cached: Keys | null = null;
async function vapid(): Promise<Keys> {
  if (cached) return cached;
  const { data } = await sb.from("server_keys").select("public_key, private_key").eq("id", "vapid").maybeSingle();
  if (data) return (cached = data);
  const k = webpush.generateVAPIDKeys();
  const { error } = await sb.from("server_keys").insert({ id: "vapid", public_key: k.publicKey, private_key: k.privateKey });
  if (error) { // another invocation created them first
    const { data: again, error: e2 } = await sb.from("server_keys").select("public_key, private_key").eq("id", "vapid").single();
    if (e2 || !again) throw e2 ?? new Error("could not load VAPID keys");
    return (cached = again);
  }
  return (cached = { public_key: k.publicKey, private_key: k.privateKey });
}

type Msg = { user_id: string; body: string; tag: string };
async function deliver(msgs: Msg[]): Promise<number> {
  if (!msgs.length) return 0;
  const users = [...new Set(msgs.map((m) => m.user_id))];
  const { data: subs, error } = await sb.from("push_subs").select("endpoint, user_id, sub").in("user_id", users);
  if (error) throw error;
  let sent = 0;
  const dead = new Set<string>();
  await Promise.all(msgs.flatMap((m) =>
    (subs ?? []).filter((s) => s.user_id === m.user_id).map(async (s) => {
      try {
        await webpush.sendNotification(
          s.sub,
          JSON.stringify({ title: "Daybook", body: m.body, tag: m.tag, url: "./#today" }),
          { TTL: 3600, urgency: "high" },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.add(s.endpoint);
        else console.error("push failed", code, (e as { body?: string }).body ?? String(e));
      }
    })
  ));
  if (dead.size) await sb.from("push_subs").delete().in("endpoint", [...dead]);
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const action = new URL(req.url).searchParams.get("action") ?? "send";
    const k = await vapid();
    if (action === "key") return json({ publicKey: k.public_key });
    webpush.setVapidDetails(CONTACT, k.public_key, k.private_key);

    if (action === "test") {
      const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data, error } = await sb.auth.getUser(token);
      if (error || !data.user) return json({ error: "Not signed in" }, 401);
      const sent = await deliver([{ user_id: data.user.id, body: "Test notification: push reminders are working.", tag: "daybook-test" }]);
      return json({ sent });
    }

    if (action === "send") {
      const { data, error } = await sb.rpc("claim_due_reminders");
      if (error) throw error;
      const rows = (data ?? []) as { user_id: string; id: string; remind_body: string | null }[];
      const sent = await deliver(rows.map((r) => ({ user_id: r.user_id, body: r.remind_body || "Task reminder", tag: r.id })));
      return json({ due: rows.length, sent });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message ?? String(e) }, 500);
  }
});
