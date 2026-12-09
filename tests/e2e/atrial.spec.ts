import { randomUUID } from "node:crypto";
import { chromium, expect, test, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { internalAccountDomain } from "../../src/lib/auth-paths";
import type { Database } from "../../src/lib/database.types";
import { dayBounds, formatDay, localFields } from "../../src/lib/schedule";
import type { Portfolio } from "../../src/lib/portfolio";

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

test("public entry points are responsive and private routes require authentication", async ({ page, baseURL }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /your peace of mind/i })).toBeVisible();
  await expect(page.getByRole("img", { name: /woman taking a quiet moment/i })).toBeVisible();
  await page.screenshot({ path: info.outputPath("landing-desktop.png"), fullPage: true, caret: "initial" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("link", { name: "Get started" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await page.screenshot({ path: info.outputPath("landing-mobile.png"), fullPage: true, caret: "initial" });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto("/notifications");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fnotifications$/);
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
    await page.goto(path);
    await expect(page.locator('input[type="email"], input[type="password"], input[name="display_name"]')).toHaveCount(0);
  }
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
  await page.goto("/settings");
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await expect(page.getByText("Privy account", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard$/);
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
  const invite = await inviteField.inputValue();

  const peer = await browser.newContext({ baseURL, timezoneId: zone });
  try {
    const caregiver = await peer.newPage();
    await signIn(caregiver, viewer.email);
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

test("Care Fund saves progress and shows it on the dashboard without a wallet connection", async ({ page }) => {
  const user = await createAccount("Care Fund test");
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, user.email);
  const panel = page.getByRole("region", { name: "Care Fund", exact: true });
  let portfolioLookups = 0;
  page.on("request", (request) => { if (request.url().endsWith("/api/care-fund/portfolio")) portfolioLookups++; });
  await panel.getByRole("link", { name: "Create a savings goal" }).click();
  await page.getByLabel("Goal name").fill("Physical therapy");
  await page.getByLabel("Target amount (USD)").fill("180");
  await page.getByLabel("Amount saved (USD)").fill("40.50");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByText("$139.50 left to save", { exact: false })).toBeVisible();
  const progress = page.getByRole("progressbar", { name: "Physical therapy savings progress" });
  await expect(progress).toHaveAttribute("value", "40.5");
  await page.getByRole("link", { name: "Edit Physical therapy" }).click();
  await page.getByLabel("Amount saved (USD)").fill("180");
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByText("Savings target reached", { exact: false })).toBeVisible();
  await page.reload();
  await expect(progress).toHaveAttribute("value", "180");
  await page.goto("/dashboard");
  await expect(panel.getByText("$180.00 saved of $180.00")).toBeVisible();
  expect(portfolioLookups).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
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
  await page.getByRole("button", { name: "Connect Public-address test wallet" }).click();
  const reply = await response;
  expect(reply.ok()).toBe(true);
  const data = await reply.json() as Portfolio;
  expect(data.holdings.some((holding) => holding.asset.id === "solana" && Number(holding.amount) > 0)).toBe(true);
  expect(data.estimatedUsd).toBeGreaterThan(0);
  expect(data.historyStatus).toBe("available");
  expect(data.history.length).toBeGreaterThan(1);
  expect(data.history.every(({ day }) => day < data.asOf.slice(0, 10))).toBe(true);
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
  await page.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Estimated wallet value" })).toHaveCount(0);
  await expect(page.getByText("$125.00 saved", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dental visit" })).toBeVisible();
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
    const feedback = control.getByRole("alert").or(control.getByRole("status"));
    for (let attempt = 0; attempt < 3; attempt++) {
      await control.getByRole("button", { name: "Enable device push" }).click();
      await expect(feedback).toBeVisible({ timeout: 25_000 });
      if (!(await feedback.innerText()).includes("push service didn’t respond")) break;
    }
    await expect(feedback).toHaveText("Push reminders are enabled on this device.");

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
