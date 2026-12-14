import { randomUUID } from "node:crypto";
import { chromium, expect, test, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { internalAccountDomain } from "../../src/lib/auth-paths";
import type { Database } from "../../src/lib/database.types";
import { dayBounds, formatDay, localFields } from "../../src/lib/schedule";
import { assets, valueHoldings, type Portfolio } from "../../src/lib/portfolio";

const testEmail = () => "atrial-" + randomUUID().slice(0, 12) + "@example.test";
const zone = "Africa/Lagos";
const accountIds = new Set<string>();
let browserErrors: string[];

function admin() {
  const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!api || !key || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(api).hostname)) {
    throw new Error("Playwright requires a local Supabase stack and its service-role key. See the README.");
  }
  return createClient<Database>(api, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function createAccount(name: string) {
  const email = testEmail();
  const result = await admin().auth.admin.createUser({
    email, email_confirm: true, user_metadata: { display_name: name, time_zone: zone },
  });
  if (result.error) throw result.error;
  accountIds.add(result.data.user.id);
  return { email, id: result.data.user.id };
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  const origin = new URL(page.url()).origin;
  const context = page.context();
  const { data, error } = await admin().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const auth = createServerClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => context.cookies(origin),
      setAll: (cookies) => context.addCookies(cookies.map(({ name, value, options }) => ({
        name, value, domain: new URL(origin).hostname, path: options.path ?? "/", httpOnly: true, sameSite: "Lax",
      }))),
    },
  });
  const session = await auth.auth.verifyOtp({ type: "email", token_hash: data.properties.hashed_token });
  if (session.error) throw session.error;
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function setDateTime(page: Page, instant: Date) {
  const fields = localFields(zone, instant.toISOString());
  await page.getByLabel("Date", { exact: true }).fill(fields.date);
  await page.getByLabel("Time", { exact: true }).fill(fields.time);
}

async function reminderTick(page: Page) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("Configure CRON_SECRET to test the real scheduler.");
  const response = await page.request.get("/api/cron/notifications", { headers: { Authorization: "Bearer " + secret } });
  expect(response.ok()).toBe(true);
  return await response.json() as { scheduled: boolean; push: "unconfigured" | { sent: number } };
}

test.beforeEach(({ page }) => {
  browserErrors = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });
});

test.afterEach(async () => {
  for (const id of accountIds) await admin().auth.admin.deleteUser(id);
  accountIds.clear();
  if (test.info().status === "passed") expect(browserErrors).toEqual([]);
});

test("the judge demo is unavailable and public pages no longer offer it", async ({ page }) => {
  for (const path of ["/demo", "/demo?section=earn"]) {
    const response = await page.request.get(path);
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain("Simulated Care Fund Earn");
  }
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/", "/sign-in", "/terms"]) {
      await page.goto(path);
      await expect(page.locator('a[href="/demo"], a[href^="/demo?"]')).toHaveCount(0);
      await expect(page.getByText(/judge demo|simulated approvals|simulated Care Fund Earn/i)).toHaveCount(0);
    }
  }
});

test("public entry points are responsive and private routes require authentication", async ({ page, baseURL }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /your peace of mind/i })).toBeVisible();
  await expect(page.getByRole("img", { name: /woman taking a quiet moment/i })).toBeVisible();
  await page.screenshot({ path: info.outputPath("landing-desktop.png"), fullPage: true, caret: "initial" });
  await page.setViewportSize({ width: 390, height: 844 });
  const getStarted = page.getByRole("banner").getByRole("button", { name: "Get started" });
  const authDialog = page.getByRole("dialog", { name: "Continue to Atrial" });
  await getStarted.click();
  await expect(authDialog).toBeVisible();
  await expect(page).toHaveURL(baseURL + "/");
  await page.keyboard.press("Escape");
  await expect(authDialog).toBeHidden();
  await expect(getStarted).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await page.screenshot({ path: info.outputPath("landing-mobile.png"), fullPage: true, caret: "initial" });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto("/notifications");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fnotifications$/);
  const editor = "/appointments?new=1";
  await page.goto(editor);
  expect(new URL(page.url()).searchParams.get("next")).toBe(editor);
  await page.goto("/contact");
  await expect(page.getByRole("link", { name: "Contact on X", exact: true })).toHaveAttribute("href", "https://x.com/chiagozie50");
  const denied = await page.request.post("/api/care-fund/portfolio", {
    headers: { Origin: baseURL! }, data: { address: "Vote111111111111111111111111111111111111111", days: 30 },
  });
  expect(denied.status()).toBe(401);
  expect((await page.request.get("/api/cron/notifications")).status()).toBe(401);
  const wrongOrigin = await page.request.post("/api/auth/privy", {
    headers: { Origin: "https://example.test" }, data: { intent: "sign-in" },
  });
  expect(wrongOrigin.status()).toBe(403);
  const noPrivySession = await page.request.post("/api/auth/privy", {
    headers: { Origin: baseURL! }, data: { intent: "sign-in" },
  });
  expect(noPrivySession.status()).toBe(401);
  for (const path of ["/sign-in", "/sign-up"]) {
    const response = await page.goto(path);
    expect(response?.headers()["referrer-policy"]).toBe("strict-origin");
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
    await expect(authDialog).toBeHidden();
  }
  expect((await page.request.get("/auth/confirm")).headers()["referrer-policy"]).toBe("strict-origin");
});

test("a Privy-provisioned account can establish a real Supabase session", async () => {
  const client = admin();
  const email = testEmail();
  const privyId = "did:privy:" + randomUUID();
  const created = await client.auth.admin.createUser({
    email, email_confirm: true, app_metadata: { atrial_privy_user_id: privyId },
    user_metadata: { display_name: "Privy test", time_zone: zone },
  });
  if (created.error) throw created.error;
  const userId = created.data.user.id;
  accountIds.add(userId);
  const link = await client.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) throw link.error;
  expect(link.data.user.id).toBe(userId);
  const browser = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const session = await browser.auth.verifyOtp({ type: "email", token_hash: link.data.properties.hashed_token });
  expect(session.error?.message).toBeUndefined();
  expect(session.data.user?.id).toBe(userId);
  expect((await browser.from("privy_accounts").select("privy_user_id").single()).data?.privy_user_id).toBe(privyId);
  expect((await browser.from("care_profiles").select("owner_id, name, time_zone").single()).data)
    .toEqual({ owner_id: userId, name: "Privy test", time_zone: zone });
});

test("a wallet-only account can access care and its internal address stays out of Settings", async ({ page }) => {
  const email = randomUUID() + "@" + internalAccountDomain;
  const created = await admin().auth.admin.createUser({
    email, email_confirm: true, app_metadata: { atrial_privy_user_id: "did:privy:" + randomUUID() },
    user_metadata: { time_zone: zone },
  });
  if (created.error) throw created.error;
  accountIds.add(created.data.user.id);
  await signIn(page, email);
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening)\.$/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add medication", exact: true }).first()).toBeVisible();
  await expect(page.locator(".stat-grid")).toHaveCount(0);
  const addName = page.getByRole("link", { name: "Add your name" });
  await expect(addName).toBeVisible();
  await addName.click();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await expect(page.getByText("Privy account", { exact: true })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Ada Example");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText(/Profile updated/)).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), Ada\.$/ })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard$/);
});

test.describe("worldwide time zones", () => {
  test.use({ timezoneId: "Asia/Kathmandu" });

  test("Settings finds Ebonyi, saves a foreign or device zone, and rejects unmatched searches on mobile", async ({ page }) => {
    const account = await createAccount("Travelling patient");
    await page.setViewportSize({ width: 320, height: 740 });
    await signIn(page, account.email);
    await page.goto("/settings");
    const search = page.getByRole("searchbox", { name: "Find a time zone" });
    const timeZone = page.getByRole("combobox", { name: "Time zone", exact: true });
    const save = page.getByRole("button", { name: "Save profile" });
    await expect(timeZone).toHaveValue("Africa/Lagos");
    await search.fill("Ebonyi");
    await expect(timeZone.getByRole("option", { name: "Nigeria · Lagos" })).toHaveCount(1);
    await expect(timeZone).toHaveValue("Africa/Lagos");
    await search.fill("unlisted location");
    await expect(page.getByText("Try your country or a nearby city in the same time zone.")).toBeVisible();
    await save.click();
    expect(await timeZone.evaluate((element: HTMLSelectElement) => element.validity.valueMissing)).toBe(true);
    await expect(page).toHaveURL(/\/settings$/);

    await search.fill("London");
    await timeZone.selectOption({ label: "United Kingdom · London" });
    await save.click();
    await expect(page.getByRole("status")).toContainText("Default time zone is United Kingdom · London.");
    await page.reload();
    await expect(timeZone).toHaveValue("Europe/London");

    await page.getByRole("button", { name: "Use device time zone" }).click();
    await expect(page.getByText("Selected Nepal · Kathmandu. Save the profile to apply it.")).toBeVisible();
    await save.click();
    await expect(page.getByRole("status").filter({ hasText: "Default time zone is Nepal · Kathmandu." })).toBeVisible();
    await page.reload();
    await expect(timeZone.locator("option:checked")).toHaveText("Nepal · Kathmandu");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test("dependent defaults stay independent and changing one preserves saved appointment instants", async ({ page }) => {
    const account = await createAccount("Family organiser");
    await signIn(page, account.email);
    await page.goto("/family?new=1");
    const search = page.getByRole("searchbox", { name: "Find a time zone" });
    const timeZone = page.getByRole("combobox", { name: "Time zone", exact: true });
    await page.getByLabel("Name", { exact: true }).fill("Care profile abroad");
    await page.getByLabel("Relationship").fill("Parent");
    await search.fill("Kiritimati");
    await timeZone.selectOption("Pacific/Kiritimati");
    await page.getByRole("button", { name: "Add dependant" }).click();
    await expect(page.getByRole("status")).toContainText("Dependant added.");
    await page.getByRole("button", { name: "Open profile" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    for (const route of ["medications", "appointments", "tests", "timeline"]) {
      await page.goto(`/${route}?new=1`);
      await expect(timeZone).toHaveValue("Pacific/Kiritimati");
    }
    await page.goto("/appointments?new=1");
    await page.getByLabel("Appointment purpose").fill("Time zone check-up");
    await page.getByLabel("Hospital or clinic").fill("Example clinic");
    const date = dayBounds("Pacific/Kiritimati", undefined, 10).date;
    await page.getByLabel("Date", { exact: true }).fill(date);
    await page.getByLabel("Time", { exact: true }).fill("09:15");
    await page.getByRole("button", { name: "Schedule appointment" }).click();
    const scheduledAt = new Date(`${date}T09:15:00+14:00`).toISOString();
    const visit = page.locator("article").filter({ has: page.getByRole("heading", { name: "Time zone check-up" }) });
    expect(new Date((await visit.locator("time").getAttribute("datetime"))!).toISOString()).toBe(scheduledAt);

    await page.goto("/family");
    await page.getByRole("link", { name: "Edit profile" }).click();
    await expect(timeZone).toHaveValue("Pacific/Kiritimati");
    await search.fill("Honolulu");
    await timeZone.selectOption("Pacific/Honolulu");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByRole("status")).toContainText("Profile updated.");
    await page.goto("/appointments?new=1");
    await expect(timeZone).toHaveValue("Pacific/Honolulu");
    await page.goto("/appointments");
    expect(new Date((await visit.locator("time").getAttribute("datetime"))!).toISOString()).toBe(scheduledAt);
    await visit.getByRole("link", { name: "Edit" }).click();
    await expect(timeZone).toHaveValue("Pacific/Kiritimati");
    await expect(page.getByLabel("Date", { exact: true })).toHaveValue(date);
    await expect(page.getByLabel("Time", { exact: true })).toHaveValue("09:15");
    await page.goto("/settings");
    await expect(timeZone).toHaveValue("Africa/Lagos");
    await expect(page.getByRole("link", { name: "Family care", exact: true }).last()).toBeVisible();
  });

  test("notes-only edits preserve the original instant in a repeated local hour", async ({ page }) => {
    const account = await createAccount("Repeated-hour test");
    const client = admin();
    const profile = await client.from("care_profiles").select("id").eq("owner_id", account.id).single();
    if (profile.error) throw profile.error;
    const instant = "2026-11-01T05:30:37Z";
    const appointment = randomUUID();
    const medicalTest = randomUUID();
    const record = randomUUID();
    const common = { care_profile_id: profile.data.id, time_zone: "America/New_York" };
    const created = await Promise.all([
      client.from("appointments").insert({ ...common, id: appointment, purpose: "Early visit", hospital: "Example clinic", scheduled_at: instant }),
      client.from("medical_tests").insert({ ...common, id: medicalTest, name: "Early test", laboratory: "Example laboratory", scheduled_at: instant }),
      client.from("health_records").insert({ ...common, id: record, title: "Early record", category: "note", notes: "Initial example note", happened_at: instant }),
    ]);
    for (const { error } of created) if (error) throw error;
    await signIn(page, account.email);

    for (const [route, id, label] of [
      ["appointments", appointment, "Visit notes (optional)"],
      ["tests", medicalTest, "Result notes (optional)"],
      ["timeline", record, "Details"],
    ]) {
      await page.goto(`/${route}?edit=${id}`);
      await expect(page.getByLabel("Time", { exact: true })).toHaveValue("01:30");
      await page.getByRole("textbox", { name: label, exact: true }).fill("Updated example note", { timeout: 10_000 });
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page).toHaveURL(/notice=saved/);
    }

    const saved = await Promise.all([
      client.from("appointments").select("instant:scheduled_at").eq("id", appointment).single(),
      client.from("medical_tests").select("instant:scheduled_at").eq("id", medicalTest).single(),
      client.from("health_records").select("instant:happened_at").eq("id", record).single(),
    ]);
    for (const { error, data } of saved) {
      if (error) throw error;
      expect.soft(new Date(data.instant).toISOString()).toBe(new Date(instant).toISOString());
    }

    await page.goto(`/appointments?edit=${appointment}`);
    await page.getByLabel("Time", { exact: true }).fill("02:30");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/notice=saved/);
    const changed = await client.from("appointments").select("scheduled_at").eq("id", appointment).single();
    if (changed.error) throw changed.error;
    expect(new Date(changed.data.scheduled_at).toISOString()).toBe("2026-11-01T07:30:00.000Z");
  });
});

test("medications, visits, tests, reminders and health records persist across the workspace", async ({ page }, info) => {
  const account = await createAccount("Maya Okafor");
  await signIn(page, account.email);
  await page.getByRole("link", { name: "Add medication" }).click();
  await page.getByLabel("Medication name").fill("Morning vitamin");
  await page.getByLabel("Dosage", { exact: true }).fill("1 tablet");
  await page.getByLabel("Dosage instructions", { exact: false }).fill("With breakfast");
  await page.getByLabel("Dose time 1", { exact: true }).fill("08:05");
  await page.getByRole("button", { name: "Add dose time" }).click();
  await page.getByLabel("Dose time 2", { exact: true }).fill("19:30");
  await page.getByRole("button", { name: "Add medication", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Medication added");
  const rows = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Morning vitamin" }) });
  await expect(rows).toHaveCount(2);
  await rows.first().getByRole("button", { name: "Mark Morning vitamin taken" }).click();
  await expect(rows.first()).toContainText("Dose marked taken");
  await expect(rows.first().getByRole("button", { name: "Skip Morning vitamin dose" })).toHaveCount(0);
  await rows.first().getByRole("button", { name: "Undo Morning vitamin dose log" }).click();
  await expect(rows.first()).toContainText("Dose log undone");
  await rows.first().getByRole("button", { name: "Mark Morning vitamin taken" }).click();
  await expect(rows.first().getByRole("button", { name: "Undo Morning vitamin dose log" })).toBeVisible();
  await rows.last().getByRole("button", { name: "Skip Morning vitamin dose" }).click();
  await expect(rows.last()).toContainText("Dose marked skipped");
  await page.getByRole("link", { name: "Dose history" }).click();
  await expect(page.getByRole("heading", { name: "Morning vitamin" })).toHaveCount(2);

  await page.goto("/appointments?new=1");
  await page.getByLabel("Appointment purpose").fill("Cardiology check-up");
  await page.getByLabel("Hospital or clinic").fill("General Hospital");
  await page.getByLabel("Doctor", { exact: false }).fill("Dr. Ade");
  await setDateTime(page, new Date(Date.now() + 3 * 60 * 60 * 1000));
  await page.getByRole("button", { name: "Schedule appointment", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Appointment scheduled");
  for (let run = 0; run < 2; run++) {
    expect((await reminderTick(page)).scheduled).toBe(true);
  }
  await page.goto("/notifications");
  const reminder = page.getByRole("listitem").filter({ hasText: "Maya Okafor · Cardiology check-up · General Hospital" });
  await expect(reminder).toHaveCount(1);
  await reminder.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Appointment details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cardiology check-up" })).toBeVisible();
  await page.goto("/notifications");
  await expect(reminder).not.toHaveClass(/unread/);

  await page.goto("/appointments");
  await page.getByRole("button", { name: "Mark complete" }).click();
  await expect(page.getByRole("status")).toContainText("Marked complete");
  await page.getByRole("link", { name: "Follow-up", exact: true }).click();
  await page.getByLabel("Appointment purpose").fill("Cardiology follow-up");
  await page.getByRole("button", { name: "Schedule appointment", exact: true }).click();
  await expect(page.getByText("Follow-up to Cardiology check-up")).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await setDateTime(page, new Date());
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Schedule the follow-up after the original appointment." })).toBeVisible();

  await page.goto("/tests?new=1");
  await page.getByLabel("Test name").fill("Blood panel");
  await page.getByLabel("Laboratory or clinic").fill("City Laboratory");
  await page.getByRole("button", { name: "Schedule medical test", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Medical test scheduled");
  await page.getByRole("link", { name: "Plan cost for Blood panel" }).click();
  await expect(page.getByLabel("Goal name")).toHaveValue("Blood panel");
  await page.getByLabel("Target amount (USD)").fill("80");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByRole("status")).toContainText("Savings goal created");
  await page.goto("/tests");
  await page.getByRole("link", { name: "View savings goal for Blood panel" }).click();
  await expect(page.getByLabel("Target amount (USD)")).toHaveValue("80");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete goal" }).click();
  await expect(page.getByRole("status")).toContainText("Savings goal deleted");
  await page.goto("/tests");
  await expect(page.getByRole("link", { name: "Plan cost for Blood panel" })).toBeVisible();
  await page.getByRole("button", { name: "Mark complete" }).click();
  await expect(page).toHaveURL(/view=history/);
  await expect(page.getByRole("heading", { name: "Blood panel" })).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByLabel("Result notes", { exact: false }).fill("Results discussed at the visit.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("View notes and results").click();
  await expect(page.getByText("Results discussed at the visit.")).toBeVisible();

  await page.goto("/timeline?new=1");
  await page.getByLabel("Title").fill("Care routine notes");
  await page.getByLabel("Details").fill("Remember to bring the results to the next visit.");
  await page.getByRole("button", { name: "Add health record" }).click();
  for (const name of ["Morning vitamin", "Cardiology check-up", "Blood panel", "Care routine notes"]) {
    await expect(page.getByRole("heading", { name, exact: true }).first()).toBeVisible();
  }
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Cardiology follow-up" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("dashboard-desktop.png"), fullPage: true, caret: "initial" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: "Health timeline", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Health timeline", exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("timeline-mobile.png"), fullPage: true, caret: "initial" });
});

test("upcoming medication dates follow the saved interval and treatment end date", async ({ page }) => {
  const account = await createAccount("Medication schedule test");
  await signIn(page, account.email);
  const now = new Date().toISOString();
  const first = dayBounds(zone, now, 4).date;
  const last = dayBounds(zone, now, 6).date;
  await page.goto("/medications?new=1");
  await page.getByLabel("Medication name").fill("Interval medication");
  await page.getByLabel("Dosage", { exact: true }).fill("One tablet");
  await page.getByLabel("Frequency").selectOption("interval");
  await page.getByLabel("Repeat every (days)").fill("2");
  await page.getByLabel("Start date", { exact: true }).fill(first);
  await page.getByLabel("End date (optional)").fill(last);
  await page.getByRole("button", { name: "Add medication", exact: true }).click();
  await expect(page.getByRole("region", { name: "Today’s schedule" }).getByRole("listitem")).toHaveCount(0);
  await page.getByRole("link", { name: "Upcoming", exact: true }).click();
  const schedule = page.getByRole("region", { name: "Next seven days" });
  await expect(schedule.getByRole("heading", { name: "Interval medication" })).toHaveCount(2);
  for (const date of [first, last]) {
    await expect(schedule.getByRole("heading", { name: formatDay(date, { weekday: "long", month: "short", day: "numeric" }) })).toBeVisible();
  }
  await expect(schedule.getByRole("button")).toHaveCount(0);
  await page.reload();
  await expect(schedule.getByRole("listitem")).toHaveCount(2);
});

test("undo leaves an archived dose in history and out of the active schedule", async ({ page }) => {
  const user = await createAccount("Archived dose account");
  const now = new Date().toISOString();
  const future = new Date(Date.now() + 45 * 60_000).toISOString();
  const timeZone = [zone, "America/Los_Angeles"].find((candidate) =>
    localFields(candidate, now).date === localFields(candidate, future).date)!;
  const { date, time } = localFields(timeZone, future);
  const profile = await admin().from("care_profiles").update({ time_zone: timeZone }).eq("owner_id", user.id).select("id").single();
  if (profile.error) throw profile.error;
  const plan = await admin().from("medications").insert({
    care_profile_id: profile.data.id, name: "Archive fixture", dosage: "1 example dose",
    start_date: date, dose_times: [time], time_zone: timeZone,
  }).select("id").single();
  if (plan.error) throw plan.error;

  await signIn(page, user.email);
  await page.goto("/medications");
  await page.getByRole("button", { name: "Skip Archive fixture dose" }).click();
  await expect(page.getByRole("button", { name: "Undo Archive fixture dose log" })).toBeVisible();
  await page.goto("/medications?edit=" + plan.data.id);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Archive medication" }).click();
  await expect(page.getByText(/Medication archived/)).toBeVisible();
  await page.getByRole("link", { name: "Dose history", exact: true }).click();
  await page.getByRole("button", { name: "Undo Archive fixture dose log" }).click();
  const history = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Archive fixture" }) });
  await expect(history).toContainText("Cancelled");
  await expect(history.getByRole("button")).toHaveCount(0);
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Archive fixture" })).toHaveCount(0);
});

test("overview shows the four earliest care events across visits and tests", async ({ page }) => {
  const user = await createAccount("Upcoming care account");
  const profile = await admin().from("care_profiles").select("id").eq("owner_id", user.id).single();
  if (profile.error) throw profile.error;
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  const visits = [1, 2, 3, 4].map((index) => ({
    care_profile_id: profile.data.id, purpose: "Upcoming visit " + index, hospital: "Example clinic",
    scheduled_at: at(index), time_zone: zone,
  }));
  const appointments = await admin().from("appointments").insert(visits);
  if (appointments.error) throw appointments.error;
  const lab = await admin().from("medical_tests").insert({
    care_profile_id: profile.data.id, name: "Later test", laboratory: "Example lab", scheduled_at: at(6), time_zone: zone,
  });
  if (lab.error) throw lab.error;

  await signIn(page, user.email);
  const rows = page.locator(".upcoming-list").filter({ hasText: "Upcoming visit 1" }).locator("li");
  await expect(rows).toHaveCount(4);
  await expect(rows).toContainText(visits.map(({ purpose }) => purpose));
  const editor = "/appointments?new=1";
  await page.goto("/sign-in?next=" + encodeURIComponent(editor));
  await expect(page).toHaveURL(new URL(editor, page.url()).href);
  await expect(page.getByLabel("Appointment purpose")).toBeVisible();
});

test("caregiver invitation, scoped viewing and revocation work through the browser", async ({ page, browser, baseURL }) => {
  const owner = await createAccount("Maya Okafor");
  const viewer = await createAccount("Jordan Lee");
  await signIn(page, owner.email);
  await page.goto("/family?new=1");
  await page.getByLabel("Name", { exact: true }).fill("Amina Okafor");
  await page.getByLabel("Relationship").fill("Parent");
  await page.getByRole("button", { name: "Add dependant" }).click();
  await expect(page.getByRole("heading", { name: "Amina Okafor" })).toBeVisible();
  await page.getByRole("button", { name: /open profile/i }).click();
  await expect(page.getByText(/you’re viewing Amina Okafor’s care/i)).toBeVisible();
  await page.goto("/timeline?new=1");
  await page.getByLabel("Title").fill("Amina’s private note");
  await page.getByLabel("Details").fill("Notes for the shared care profile.");
  await page.getByRole("button", { name: "Add health record" }).click();
  await expect(page.getByRole("heading", { name: "Amina’s private note" })).toBeVisible();
  await page.goto("/family");
  await page.getByText("Manage caregiver access").click();
  await page.getByLabel("Caregiver’s email").fill(viewer.email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  const inviteField = page.getByLabel("Invitation link");
  await expect(inviteField).toBeVisible();
  const revokedInvite = await inviteField.inputValue();
  await page.getByRole("button", { name: "Revoke invitation" }).click();
  await expect(page.getByText("Invitation revoked.", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Manage caregiver access").click();
  await expect(page.getByRole("list", { name: "Pending invitations" })).toHaveCount(0);
  await page.getByLabel("Caregiver’s email").fill(viewer.email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(inviteField).toBeVisible();
  const invite = await inviteField.inputValue();
  expect(invite).not.toBe(revokedInvite);

  const peer = await browser.newContext({ baseURL, timezoneId: zone });
  try {
    const caregiver = await peer.newPage();
    await signIn(caregiver, viewer.email);
    await caregiver.goto(revokedInvite);
    await expect(caregiver.getByRole("heading", { name: "Invitation unavailable." })).toBeVisible();
    await caregiver.goto(invite);
    await expect(caregiver.getByText("Amina’s private note")).toHaveCount(0);
    await caregiver.getByRole("button", { name: "Accept invitation" }).click();
    await expect(caregiver.getByRole("heading", { name: "Amina Okafor" })).toBeVisible();
    await caregiver.goto("/timeline");
    await expect(caregiver.getByRole("heading", { name: "Amina’s private note" })).toBeVisible();
    await expect(caregiver.getByRole("link", { name: "Add health record" })).toHaveCount(0);
    await page.reload();
    await page.getByText("Manage caregiver access").click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Remove access" }).click();
    await expect(page.getByRole("status")).toContainText("Caregiver access removed");
    await caregiver.reload();
    await expect(caregiver.getByRole("heading", { name: "Amina’s private note" })).toHaveCount(0);
    await expect(caregiver.getByRole("heading", { name: "Health timeline" })).toBeVisible();
  } finally {
    await peer.close();
  }
});

test("a Family care link guides the owner and only works for the invited email", async ({ page, browser, baseURL }) => {
  const owner = await createAccount("Example organiser");
  const invited = await createAccount("Invited caregiver");
  const other = await createAccount("Other account");
  await signIn(page, owner.email);
  await page.goto("/family?new=1");
  await page.getByLabel("Name", { exact: true }).fill("Demo dependant");
  await page.getByLabel("Relationship").fill("Parent");
  await page.getByRole("button", { name: "Add dependant" }).click();
  await expect(page.getByRole("heading", { name: "Demo dependant" })).toBeVisible();
  await page.getByText("Manage caregiver access").click();
  const address = page.getByLabel("Caregiver’s email");
  await expect(address).toHaveJSProperty("required", true);
  await address.fill(invited.email);
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = page.getByLabel("Invitation link");
  await expect(link).toBeVisible();
  await link.focus();
  const linkUrl = new URL(await link.inputValue());
  expect(linkUrl.origin).toBe(baseURL);
  const invite = linkUrl.pathname;
  await page.goto(invite);
  await expect(page.getByRole("heading", { name: "Your caregiver invitation." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);

  const guest = await browser.newContext({ baseURL, timezoneId: "Europe/London" });
  try {
    const recipient = await guest.newPage();
    await recipient.goto(invite);
    const signInUrl = new URL(`/sign-in?next=${encodeURIComponent(invite)}`, baseURL).href;
    await expect(recipient).toHaveURL(signInUrl);
    await expect(recipient.getByRole("heading", { name: "Accept your caregiver invitation." })).toBeVisible();
    await signIn(recipient, other.email);
    await recipient.goto("/family");
    await expect(recipient.getByRole("link", { name: "Review invitation" })).toHaveCount(0);
    await recipient.goto(invite);
    await expect(recipient.getByRole("heading", { name: "Invitation unavailable." })).toBeVisible();
    await expect(recipient.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);
    await recipient.getByRole("button", { name: "Use a different email" }).click();
    await expect(recipient).toHaveURL(signInUrl);

    await signIn(recipient, invited.email);
    await recipient.goto("/family");
    await expect(recipient.getByRole("heading", { name: "Demo dependant" })).toHaveCount(0);
    await recipient.getByRole("link", { name: "Review invitation" }).click();
    await expect(recipient).toHaveURL(new URL(invite, baseURL).href);
    await expect(recipient.getByRole("heading", { name: "Accept caregiver access." })).toBeVisible();
    await expect(recipient.getByText("Demo dependant", { exact: true })).toHaveCount(0);
    await recipient.getByRole("button", { name: "Accept invitation" }).click();
    await expect(recipient.getByRole("heading", { name: "Demo dependant" })).toBeVisible();
    await expect(recipient.getByText("Can view care", { exact: true })).toBeVisible();

    await recipient.goto(invite);
    await expect(recipient.getByRole("heading", { name: "Invitation already accepted." })).toBeVisible();
    await page.goto("/family");
    await page.getByText("Manage caregiver access").click();
    await expect(page.getByRole("list", { name: "Caregivers", exact: true })).toContainText(invited.email);
    await expect(page.getByRole("list", { name: "Pending invitations" })).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

test("Receive shows full address, reports clipboard results and checks confirmed balances at narrow widths", async ({ page, context, baseURL }, info) => {
  const user = await createAccount("Receive test account");
  const address = "Vote111111111111111111111111111111111111111";
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
  await page.addInitScript((address) => {
    const account = { address, publicKey: new Uint8Array(32), chains: ["solana:mainnet"], features: [] };
    window.addEventListener("wallet-standard:app-ready", (event) => {
      (event as CustomEvent<{ register: (wallet: object) => void }>).detail.register({ version: "1.0.0", name: "Test wallet",
        icon: "data:image/png;base64,AA==", chains: ["solana:mainnet"], accounts: [account], features: {
          "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
        } });
    });
  }, address);
  let increased = false;
  let quoteAt: number | null = null;
  await page.route("**/api/care-fund/portfolio", async (route) => {
    const now = new Date().toISOString();
    if (route.request().postDataJSON().days) {
      const valuation = quoteAt === null ? valueHoldings([], new Map()) : valueHoldings([{ asset: assets[1], amount: "2" }],
        new Map([[assets[1].id, { name: "USDC", price: 1, change24h: null, marketCap: null,
          updatedAt: new Date(quoteAt - 14 * 60_000).toISOString() }]]), quoteAt);
      await route.fulfill({ json: { ...valuation, asOf: now, history: [],
        historyStatus: quoteAt === null ? "empty" : "unavailable" } satisfies Portfolio });
    }
    else await route.fulfill({ json: { holdings: increased ? [{ asset: assets[1], amount: "2" }] : [], asOf: now } });
  });
  await signIn(page, user.email);
  await page.goto("/care-fund?new=1");
  await page.getByLabel("Goal name").fill("Sample medical goal");
  await page.getByLabel("Target amount (USD)").fill("100");
  await page.getByLabel("Amount saved (USD)").fill("25");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByRole("button", { name: /Connect .*wallet|Use Atrial wallet/ })).toHaveCount(0);
  await expect(page.getByText("$75.00 left to save", { exact: false })).toBeVisible();
  await expect(page.getByText("$100.00 wallet-only shortfall", { exact: false })).toBeVisible();
  await page.getByText("Supported assets", { exact: true }).click();
  const range = page.getByRole("combobox", { name: "Chart range" });
  await expect(range).toHaveValue("30");
  await expect(range.getByRole("option", { name: "30 days" })).toHaveCount(1);
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 926 }, { width: 1280, height: 900 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    const mint = page.getByText(assets[1].mint, { exact: true });
    await expect(mint).toBeVisible();
    expect(await mint.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect((await range.boundingBox())?.width).toBeGreaterThanOrEqual(110);
    await page.getByRole("button", { name: "Receive", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Receive on Solana" });
    await expect(dialog.getByText(address, { exact: true })).toBeVisible();
    await expect(dialog.getByRole("img", { name: /QR code/ })).toBeVisible();
    await expect(dialog.getByText("Solana mainnet only")).toBeVisible();
    await dialog.screenshot({ path: info.outputPath(`receive-${viewport.width}.png`) });
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
  }
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Receive on Solana" });
  await dialog.getByRole("button", { name: "Copy address" }).click();
  await expect(dialog.getByText("Address copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
  await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("denied"); } } }); });
  await dialog.getByRole("button", { name: "Copy address" }).click();
  await expect(dialog.getByText(/Copy failed/)).toBeVisible();
  await expect(dialog.getByText("Confirmed balances checked.")).toBeVisible();
  increased = true;
  await dialog.getByRole("button", { name: "Refresh confirmed balances" }).click();
  await expect(dialog.getByText("Confirmed balance increased for USDC.")).toBeVisible();
  await page.keyboard.press("Escape");
  quoteAt = Date.now();
  await page.clock.install({ time: quoteAt });
  await page.getByRole("button", { name: "Refresh balances", exact: true }).click();
  await expect(page.locator(".portfolio-value")).toHaveText("$2.00");
  await page.clock.fastForward(2 * 60_000);
  await expect(page.locator(".portfolio-value")).toHaveText("Price incomplete");
});


test("Settings exports only the signed-in account and deletes a disposable Atrial account", async ({ page }) => {
  const user = await createAccount("Data control test account");
  await signIn(page, user.email);
  await page.goto("/settings");
  const exportLink = page.getByRole("link", { name: "Export my data" });
  const response = await page.request.get((await exportLink.getAttribute("href"))!);
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-disposition"]).toContain("attachment");
  const data = await response.json();
  expect(data.account.email).toBe(user.email);
  expect(data.profiles).toHaveLength(1);
  expect(data.profiles[0].name).toBe("Data control test account");
  await page.getByText("Delete my account", { exact: true }).click();
  await page.getByLabel("I have checked access to any wallet funds.").check();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: "Permanently delete account" }).click();
  await expect(page.getByText("Your Atrial account was deleted.")).toBeVisible();
  expect((await admin().auth.admin.getUserById(user.id)).data.user).toBeNull();
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("Care Fund saves progress and shows it on the dashboard without a wallet connection", async ({ page }) => {
  const user = await createAccount("Care Fund test");
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, user.email);
  const panel = page.getByRole("region", { name: "Care Fund", exact: true });
  let portfolioLookups = 0;
  page.on("request", (request) => { if (request.url().endsWith("/api/care-fund/portfolio")) portfolioLookups++; });
  await panel.getByRole("link", { name: "Create a savings goal" }).click();
  await page.getByLabel("Goal name").fill("Physical therapy");
  const saved = page.getByLabel("Amount saved (USD)");
  const preview = page.locator("output");
  await page.getByLabel("Target amount (USD)").fill("180");
  await saved.fill("1e2");
  await expect(preview).toBeEmpty();
  expect(await saved.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false);
  await saved.clear();
  await expect(preview).toContainText("$180.00 left to save");
  await saved.fill("200");
  await expect(preview).toContainText("Savings target reached");
  await saved.fill("40.50");
  await expect(preview).toContainText("$139.50 left to save");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByText("$139.50 left to save", { exact: false })).toBeVisible();
  const progress = page.getByRole("progressbar", { name: "Physical therapy savings progress" });
  await expect(progress).toHaveAttribute("value", "40.5");
  await page.getByRole("link", { name: "Edit Physical therapy" }).click();
  await expect(preview).toContainText("$139.50 left to save");
  await page.getByLabel("Amount saved (USD)").fill("180");
  await expect(preview).toContainText("Savings target reached");
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByText("Savings target reached", { exact: false })).toBeVisible();
  await page.reload();
  await expect(progress).toHaveAttribute("value", "180");
  await page.goto("/dashboard");
  await expect(panel.getByText("$180.00 saved of $180.00")).toBeVisible();
  expect(portfolioLookups).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test("Care Fund compares each full cost with days that have prices", async ({ page }) => {
  const user = await createAccount("Care cost comparison");
  await page.addInitScript(() => {
    const account = { address: "Vote111111111111111111111111111111111111111", publicKey: new Uint8Array(32), chains: ["solana:mainnet"], features: [] };
    window.addEventListener("wallet-standard:app-ready", (event) => {
      (event as CustomEvent<{ register: (wallet: object) => void }>).detail.register({ version: "1.0.0", name: "Test wallet",
        icon: "data:image/png;base64,AA==", chains: account.chains, accounts: [account], features: {
          "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
        } });
    });
  });
  const history = [110, 95, 100].map((value, index) => ({ day: ["2026-04-02", "2026-04-12", "2026-04-14"][index], value, prices: { solana: value } }));
  await page.route("**/api/care-fund/portfolio", (route) => route.fulfill({ json: {
    ...valueHoldings([{ asset: assets[0], amount: "1" }], new Map()),
    asOf: "2026-04-15T12:00:00Z", history, historyStatus: "available",
  } satisfies Portfolio }));
  await signIn(page, user.email);
  for (const [name, cost] of [["Eye exam", "100"], ["Refill", "50"]]) {
    await page.goto("/care-fund?new=1");
    await page.getByLabel("Goal name").fill(name);
    await page.getByLabel("Target amount (USD)").fill(cost);
    await page.getByLabel("Amount saved (USD)").fill("25");
    await page.getByRole("button", { name: "Create goal" }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  const chart = page.locator("#care-history");
  await page.getByRole("article").filter({ hasText: "Eye exam" }).getByRole("link", { name: /Compare past prices/ }).click();
  await expect(chart).toContainText("2 of 3 days");
  await expect(chart.locator(".recharts-reference-line-line")).toHaveAttribute("y", "100");
  await page.getByLabel("Chart range").selectOption("7");
  await expect(chart).toContainText("1 of 2 days");
  await expect(chart).toContainText("$5.00");
  await expect(chart).toContainText("Days without complete prices excluded: 5");
  await page.getByLabel("Compare care cost").selectOption({ label: "Refill ($50.00)" });
  await expect(chart).toContainText("2 of 2 days");
  await expect(chart).not.toContainText("$5.00");
  await expect(chart.locator(".recharts-reference-line-line")).toHaveAttribute("y", "50");
  await page.getByLabel("Chart range").selectOption("90");
  await expect(chart).toContainText("3 of 3 days");
  await expect(chart).toContainText("Days without complete prices excluded: 87");
  const quotes = [61.148896471788454, 59.16416843589594, 59.685730698323255, 62.36208739019258, 57.954418184237866, 57.293946304945344, 57.094399506294025];
  const amount = "0.00945";
  const spot = 57.30753746845857;
  await page.route("**/api/care-fund/portfolio", (route) => route.fulfill({ json: {
    ...valueHoldings([{ asset: assets[0], amount }], new Map([["solana", {
      name: "Solana", price: spot, change24h: null, marketCap: null, updatedAt: new Date().toISOString(),
    }]])),
    asOf: "2026-12-14T12:00:00Z", historyStatus: "available",
    history: quotes.map((price, index) => ({ day: `2026-12-${String(index + 7).padStart(2, "0")}`, value: Number(amount) * price, prices: { solana: price } })),
  } satisfies Portfolio }));
  await page.goto("/care-fund?new=1");
  await page.getByLabel("Goal name").fill("Lab visit");
  await page.getByLabel("Target amount (USD)").fill("200");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByRole("heading", { name: "Lab visit" })).toBeVisible();
  await page.getByLabel("Chart range").selectOption("7");
  await expect(page.locator(".portfolio-value")).toHaveText("$0.54155623");
  await expect(page.locator(".holdings-list")).toContainText("$57.30753746845857 per SOL");
  await expect(chart).toContainText("0 of 7 days");
  await expect(chart.locator(".recharts-reference-line-line")).toHaveCount(0);
  const curve = chart.locator(".recharts-area-curve");
  await expect.poll(async () => (await curve.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  await chart.getByText("View chart data").click();
  const rows = chart.locator("tbody tr");
  await expect(rows.first()).toContainText("$0.5395420753344785");
  await expect(rows.first()).toContainText("SOL $57.094399506294025");
  await expect(rows.nth(1)).toContainText("$0.5414277925817335");
  const include = chart.getByRole("checkbox", { name: /Include the \$200.00 target/ });
  await include.check();
  await expect(chart.locator(".recharts-reference-line-line")).toHaveAttribute("y", "200");
  await include.uncheck();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(async () => (await curve.boundingBox())?.width ?? Infinity).toBeLessThan(320);
  await expect.poll(async () => (await curve.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("a Wallet Standard connection reads live Solana balances and CoinGecko market history", async ({ page }, info) => {
  const user = await createAccount("Maya Okafor");
  const address = process.env.E2E_WALLET_ADDRESS || "Vote111111111111111111111111111111111111111";
  // This browser fixture registers a public address through the Wallet Standard interface.
  // The app's requests go to the configured Solana RPC and CoinGecko without interception.
  await page.addInitScript((address) => {
    const account = { address, publicKey: new Uint8Array(32), chains: ["solana:mainnet"], features: [] };
    const wallet = {
      version: "1.0.0",
      name: "Public-address test wallet",
      icon: "data:image/png;base64,AA==",
      chains: ["solana:mainnet"],
      accounts: [account],
      features: {
        "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
        "standard:disconnect": { version: "1.0.0", disconnect: async () => undefined },
        "standard:events": { version: "1.0.0", on: () => () => undefined },
      },
    };
    window.addEventListener("wallet-standard:app-ready", (event) => {
      (event as CustomEvent<{ register: (wallet: object) => void }>).detail.register(wallet);
    });
  }, address);
  await signIn(page, user.email);
  const visitDate = new Date(Date.now() + 3 * 86_400_000);
  await page.goto("/appointments?new=1");
  await page.getByLabel("Appointment purpose").fill("Dental visit");
  await page.getByLabel("Hospital or clinic").fill("Test clinic");
  await setDateTime(page, visitDate);
  await page.getByRole("button", { name: "Schedule appointment", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Appointment scheduled");
  await page.getByRole("link", { name: "Plan cost for Dental visit" }).click();
  await expect(page.getByLabel("Goal name")).toHaveValue("Dental visit");
  await expect(page.getByLabel("Target date (optional)")).toHaveValue(localFields(zone, visitDate.toISOString()).date);
  await page.getByLabel("Target amount (USD)").fill("500");
  await page.getByLabel("Amount saved (USD)").fill("125");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByRole("heading", { name: "Dental visit" })).toBeVisible();
  const response = page.waitForResponse((result) => result.url().endsWith("/api/care-fund/portfolio") && result.request().method() === "POST");
  await page.getByRole("button", { name: "Refresh balances", exact: true }).click();
  const reply = await response;
  expect(reply.ok()).toBe(true);
  const data = await reply.json() as Portfolio;
  expect(data.holdings.some((holding) => holding.asset.id === "solana" && Number(holding.amount) > 0)).toBe(true);
  expect(data.estimatedUsd).toBeGreaterThan(0);
  expect(data.historyStatus).toBe("available");
  expect(data.history.length).toBeGreaterThan(1);
  expect(data.history.every(({ day }) => day < data.asOf.slice(0, 10))).toBe(true);
  for (const point of data.history) {
    const total = data.holdings.reduce((sum, { amount, asset }) => sum + Number(amount) * point.prices[asset.id]!, 0);
    expect(point.value).toBe(total);
  }
  await expect(page.getByText(/% covered/)).toBeVisible();
  await expect(page.getByText("$125.00 saved", { exact: true })).toBeVisible();
  expect(data.oldestPriceAt).toBeTruthy();
  await expect(page.getByText(/oldest price update/i)).toBeVisible();
  await page.getByText("View chart data", { exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  let extraPortfolioRequests = 0;
  page.on("request", (request) => { if (request.url().endsWith("/api/care-fund/portfolio")) extraPortfolioRequests++; });
  await page.getByRole("combobox", { name: "Chart range" }).selectOption("7");
  const chartRows = page.getByRole("table").locator("tbody tr");
  await expect(chartRows).toHaveCount(data.history.filter(({ day }) => {
    const age = Date.parse(data.asOf.slice(0, 10)) - Date.parse(day);
    return age <= 7 * 24 * 60 * 60 * 1000;
  }).length);
  const week = data.history.filter(({ day }) => Date.parse(data.asOf.slice(0, 10)) - Date.parse(day) <= 7 * 86_400_000);
  const covered = week.filter(({ value }) => value >= 500).length;
  await expect(page.getByText(covered + " of " + week.length + " priced days covered")).toBeVisible();
  expect(extraPortfolioRequests).toBe(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: info.outputPath("care-fund-live.png"), fullPage: true, caret: "initial" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await expect.poll(() => page.locator(".chart-wrap .recharts-wrapper").evaluate((el) => el.clientWidth)).toBeLessThan(390);
  await expect(page.locator(".chart-wrap .recharts-area-curve")).toBeVisible();
  await expect(page.getByRole("button", { name: /Connect .*wallet|Use Atrial wallet|Disconnect/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Estimated wallet value" })).toBeVisible();
  await expect(page.getByText("$125.00 saved", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dental visit" })).toBeVisible();
});

test("device push can be enabled when the browser holds another account’s subscription", async ({ page, context, baseURL }) => {
  test.skip(!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT,
    "Configure VAPID keys to test subscription registration.");
  const previous = await createAccount("Previous push account");
  const current = await createAccount("Current push account");
  const stale = "https://fcm.googleapis.com/fcm/send/" + randomUUID();
  const fresh = "https://fcm.googleapis.com/fcm/send/" + randomUUID();
  const keys = { p256dh: "a".repeat(87), auth: "a".repeat(22) };
  const { error } = await admin().from("push_subscriptions").insert({
    user_id: previous.id, endpoint: stale, p256dh: keys.p256dh, auth_key: keys.auth,
  });
  if (error) throw error;

  await context.grantPermissions(["notifications"], { origin: baseURL });
  await page.addInitScript(({ stale, fresh, keys }) => {
    let endpoint: string | null = stale;
    function subscription(address: string): PushSubscription {
      return {
        endpoint: address, expirationTime: null, options: { applicationServerKey: null, userVisibleOnly: true },
        unsubscribe: async () => { endpoint = null; return true; },
        toJSON: () => ({ endpoint: address, expirationTime: null, keys }),
        getKey: () => null,
      };
    }
    PushManager.prototype.getSubscription = async () => endpoint ? subscription(endpoint) : null;
    PushManager.prototype.subscribe = async () => subscription(endpoint ??= fresh);
  }, { stale, fresh, keys });

  await signIn(page, current.email);
  await page.goto("/notifications");
  await page.getByRole("button", { name: "Enable device push" }).click();
  await expect(page.getByText("Push reminders are enabled on this device.")).toBeVisible();
  const subscriptions = await admin().from("push_subscriptions").select("endpoint, user_id").in("endpoint", [stale, fresh]);
  expect(subscriptions.error).toBeNull();
  expect(subscriptions.data).toEqual(expect.arrayContaining([
    { endpoint: stale, user_id: previous.id }, { endpoint: fresh, user_id: current.id },
  ]));
});

test("Brave device push explains a push service error when site notifications are allowed", async ({ page }) => {
  test.skip(!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT,
    "Configure VAPID keys to test browser push registration.");
  const account = await createAccount("Brave push test account");
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "brave", { value: { isBrave: async () => true } });
    Object.defineProperty(Notification, "permission", { value: "granted" });
    PushManager.prototype.subscribe = async () => {
      throw new DOMException("Registration failed - push service error", "AbortError");
    };
  });

  await signIn(page, account.email);
  await page.goto("/notifications");
  await page.getByRole("button", { name: "Enable device push" }).click();
  await expect(page.locator(".push-control").getByRole("alert"))
    .toContainText("Open brave://settings/privacy and check “Use Google services for push messaging”.");
  await expect(page.getByRole("button", { name: "Enable device push" })).toBeEnabled();
});

test("a subscribed device receives real Web Push from the reminder worker", async ({ baseURL }) => {
  test.skip(process.env.E2E_WEB_PUSH !== "1", "Enable E2E_WEB_PUSH to verify delivery using Microsoft Edge and configured VAPID keys.");
  const account = await createAccount("Push test account");
  const context = await chromium.launchPersistentContext("", {
    baseURL, channel: "msedge", headless: true, ignoreDefaultArgs: ["--disable-background-networking"],
  });
  try {
    await context.grantPermissions(["notifications"], { origin: baseURL });
    const device = context.pages()[0];
    await signIn(device, account.email);
    await device.goto("/notifications");
    const control = device.locator(".push-control");
    await control.getByRole("button", { name: "Enable device push" }).click();
    await expect(control.getByRole("alert").or(control.getByRole("status")))
      .toHaveText("Push reminders are enabled on this device.", { timeout: 70_000 });

    const profile = await admin().from("care_profiles").select("id").eq("owner_id", account.id).eq("kind", "self").single();
    if (profile.error) throw profile.error;
    const appointment = await admin().from("appointments").insert({
      care_profile_id: profile.data.id, purpose: "Private push test appointment", hospital: "Test clinic",
      time_zone: "UTC", scheduled_at: new Date(Date.now() + 3_600_000).toISOString(), reminder_minutes: 120,
    });
    if (appointment.error) throw appointment.error;

    const [tick] = await Promise.all([
      reminderTick(device),
      expect.poll(() => device.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        const alert = (await registration.getNotifications()).find(({ title }) => title === "Atrial reminder");
        return alert && { title: alert.title, body: alert.body };
      }), { intervals: [150, 300, 500], timeout: 40_000 }).toEqual({
        title: "Atrial reminder", body: "Open Atrial to view a healthcare reminder.",
      }),
    ]);
    expect(tick.scheduled && typeof tick.push !== "string" && tick.push.sent > 0).toBe(true);

    await device.getByRole("button", { name: "Disable device push" }).click();
    await expect(device.getByText("Push reminders are disabled on this device.")).toBeVisible();
  } finally {
    await context.close();
  }
});
