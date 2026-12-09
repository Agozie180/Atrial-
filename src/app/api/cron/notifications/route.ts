import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import type { PushDelivery } from "@/lib/database.types";
import { pushConfiguration } from "@/lib/push-config";
import { isPushEndpoint } from "@/lib/push-endpoint";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

function response(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function authenticated(header: string | null, secret: string) {
  if (!header || secret.length < 32) return false;
  const actual = Buffer.from(header);
  const expected = Buffer.from("Bearer " + secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

type DeliveryResult = "sent" | "retry" | "expired" | "failed";

async function send(delivery: PushDelivery, vapidDetails: { publicKey: string; privateKey: string; subject: string }): Promise<DeliveryResult> {
  if (!isPushEndpoint(delivery.endpoint)) return "failed";
  try {
    await webpush.sendNotification({
      endpoint: delivery.endpoint, keys: { p256dh: delivery.p256dh, auth: delivery.auth_key },
    }, JSON.stringify({ id: delivery.notification_id }), {
      vapidDetails, TTL: delivery.ttl, urgency: "normal", timeout: 6500,
      topic: delivery.notification_id.replaceAll("-", ""),
    });
    return "sent";
  } catch (error) {
    const code = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 0;
    if (code === 404 || code === 410) return "expired";
    if (code === 0 || code === 408 || code === 429 || code >= 500) return "retry";
    return "failed";
  }
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authenticated(request.headers.get("authorization"), secret)) return response({ error: "Unauthorized" }, 401);
  const supabase = createServiceClient();
  if (!supabase) return response({ error: "Reminder worker is unconfigured" }, 503);
  const tick = await supabase.rpc("run_reminder_tick");
  if (tick.error) return response({ error: "Reminder scheduling failed" }, 503);

  const vapidDetails = pushConfiguration();
  if (!vapidDetails) return response({ scheduled: true, push: "unconfigured" });

  const deliveryCounts = { sent: 0, retry: 0, expired: 0, failed: 0 };
  const batchSize = 20;
  const deadline = Date.now() + 38_000;
  for (let batch = 0; batch < 4 && Date.now() < deadline; batch++) {
    const claimed = await supabase.rpc("claim_push_deliveries", { batch_size: batchSize });
    if (claimed.error) return response({ error: "Push delivery queue unavailable" }, 503);
    const jobs = claimed.data ?? [];
    if (!jobs.length) break;
    const results = await Promise.all(jobs.map(async (job) => {
      const outcome = await send(job, vapidDetails);
      deliveryCounts[outcome]++;
      return supabase.rpc("finish_push_delivery", { delivery_id: job.delivery_id, lease: job.lease, outcome });
    }));
    if (results.some((result) => result.error)) return response({ error: "Push delivery status could not be recorded" }, 503);
    if (jobs.length < batchSize) break;
  }
  return response({ scheduled: true, push: deliveryCounts });
}
