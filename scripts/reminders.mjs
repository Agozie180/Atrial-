import nextEnv from "@next/env";
import { setTimeout } from "node:timers/promises";

nextEnv.loadEnvConfig(process.cwd(), true);

const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
const secret = process.env.CRON_SECRET;
if (!secret || secret.length < 32) {
  throw new Error("Set CRON_SECRET in .env.local before starting the reminder worker.");
}

const destination = new URL("/api/cron/notifications", origin);
const shutdown = new AbortController();
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());

while (!shutdown.signal.aborted) {
  const start = Date.now();
  try {
    const response = await fetch(destination, {
      headers: { Authorization: "Bearer " + secret },
      signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(55_000)]),
      redirect: "error",
    });
    if (response.ok) console.log(new Date().toISOString(), "Reminders processed", await response.json());
    else console.error(new Date().toISOString(), "Reminder worker returned HTTP " + response.status);
  } catch {
    if (!shutdown.signal.aborted) console.error(new Date().toISOString(), "Could not reach the reminder route.");
  }
  await setTimeout(Math.max(1000, 60_000 - (Date.now() - start)), undefined, { signal: shutdown.signal })
    .catch(() => undefined);
}
