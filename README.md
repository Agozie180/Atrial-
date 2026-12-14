# Atrial

**Your health. Your schedule. Your peace of mind.**

[![Open the live app](https://img.shields.io/badge/Live_app-Atrial-E10600?style=flat-square)](https://atrial-6j5s.vercel.app/)
[![Solana mainnet](https://img.shields.io/badge/Solana-Mainnet-0A0A0A?style=flat-square&logo=solana&logoColor=white)](https://solana.com/developers/docs)
[![CoinGecko API](https://img.shields.io/badge/CoinGecko-API-0A0A0A?style=flat-square&logo=coingecko&logoColor=white)](https://docs.coingecko.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth_%26_Postgres-0A0A0A?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/docs)
[![MIT license](https://img.shields.io/badge/License-MIT-0A0A0A?style=flat-square)](LICENSE)

Atrial brings medications, appointments, lab tests, care history and family care into one private workspace. **Care Fund is a core feature of Atrial.** Turn the cost of an upcoming visit or test into a savings goal, record what you’ve saved and see what’s left on your personal dashboard. [Long Tail Consumer Apps hackathon](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/) · [Open Atrial](https://atrial-6j5s.vercel.app/)

The [judge guide](judge.md) walks through the live app on Solana mainnet, including the CoinGecko price comparison and optional Care Fund Earn.

On 12 December 2026, the owner reported successfully depositing funds, using Earn, sending to a different address and inviting another email with Family care manager access. [Validation details](docs/audit-2026-12-10.md#12-december-2026-current-status)

## Atrial in action

**Daily care at a glance.** The overview brings together scheduled doses, appointments, lab tests and recent activity. The personal dashboard also shows Care Fund goals and savings progress.

![Atrial desktop dashboard showing today's medication, upcoming visits and care activity](docs/media/dashboard.png)

**Plan for a care expense.** Open **Plan cost** on a scheduled appointment or test. Atrial pre-fills its name and date. Enter the expected cost and what you’ve already put aside to save a goal linked to that visit.

![A user opens Plan cost on a scheduled appointment and saves a linked goal in Care Fund](docs/media/plan-care-expense.gif)

**Check wallet coverage before the visit.** Care Fund uses your active Solana wallet to compare its value with a goal and show how coverage changes across historical prices. The recording shows sample care records, a public Solana address and CoinGecko prices captured on 11 December 2026. These recordings predate the active-wallet update; the current app loads the wallet automatically.

![Care Fund shows confirmed holdings, CoinGecko price time, goal coverage and a changing history range](docs/media/care-fund-market-history.gif)

**Review care on a phone.** The timeline groups medication logs, visits, tests and notes in date order.

<img src="docs/media/timeline-mobile.png" width="390" alt="Mobile health timeline showing sample medication activity, a completed visit and a lab test">

## What you can do

| Workspace | Features |
| --- | --- |
| **Overview** | See today's doses, upcoming care, reminders and completed activity. Open savings goals from the personal dashboard. |
| **Medications** | Set daily, weekday or interval schedules, dosage instructions, multiple dose times, treatment dates and refill reminders. Log taken or skipped doses, undo a settled log to correct it, and review missed doses in the history. Changes are recorded in the data export. |
| **Appointments** | Save hospital, doctor, location and visit details. Schedule a reminder, record completion and link a later follow-up to the original appointment. |
| **Medical tests** | Schedule labs, save preparation and result notes, mark completion and review past tests. |
| **Health timeline** | Filter a chronological history of healthcare activity and add dated care notes, symptoms, diagnoses and procedures. |
| **Family care** | Create separate dependant profiles with their own time zones. Copy an invitation link for the caregiver’s email address and grant view or manage access. |
| **Notifications** | Read reminders in the app, open the original dose, plan, visit or test, and enable Web Push on a supported device. |
| **Settings** | Set your personal time zone, manage sign-in methods, copy or scan the active wallet address, export owned Atrial records and remove the Atrial account. Embedded wallets also offer Privy’s wallet export dialog. |
| **Care Fund** | Plan a visit or test, record savings and compare confirmed on-chain holdings. Receive SOL, USDC, USDT or JUP at your active Solana address. With Earn enabled, opt in to variable yield through Jupiter Lend with eligible SOL, USDC or USDT. With Send enabled, transfer supported assets to another Solana address. |

## How CoinGecko API is used

A caregiver who has a lab estimate can check how much of the bill their supported holdings could cover and see the largest shortfall those same holdings would have had over the selected period. CoinGecko supplies the prices behind both calculations. Atrial displays the wallet estimate separately from the amount the user records as saved.

- **Current estimate.** A single server-side `GET /coins/markets` request looks up SOL, USDC, USDT and JUP by CoinGecko ID. For each confirmed holding, Atrial shows the asset name, USD price, 24-hour change when available and price timestamp. It multiplies each amount by its quote, adds the resulting values and compares the total with each goal. Care Fund shows the oldest quote used when every holding has a price timestamp. [CoinGecko markets](https://docs.coingecko.com/reference/coins-markets)
- **Historical coverage.** Atrial requests `GET /coins/{id}/market_chart` with `days=91` for each supported asset held to obtain daily samples. It values today’s quantities at those daily prices over the last 7, 30 or 90 completed UTC days. For a linked care goal, the selected window shows how many priced days would have covered the target and the largest shortfall. The same wallet estimate is compared with each goal independently. [CoinGecko market chart](https://docs.coingecko.com/reference/coins-id-market-chart)
- **Missing data.** Atrial shows confirmed balances and the priced subtotal when a spot quote is missing or older than 15 minutes. It withholds full coverage until all supported holdings have a recent price and skips chart dates with incomplete quotes. Keys stay on the server. Market responses are cached by query, and linked attribution appears alongside market values, charts and coverage. [CoinGecko attribution guide](https://brand.coingecko.com/resources/attribution-guide)

If CoinGecko reports that a key belongs to the other tier, Atrial retries against that tier’s endpoint. With the CoinGecko Demo API tier, a `401` from the Demo endpoint can trigger a retry against the public endpoint without the key. Set `COINGECKO_API_TIER` to match the key issued for your project.

The application calls the REST API. The **CoinGecko Docs MCP** and **Agent Skill** were used to check plan access and daily chart rules. The **CoinGecko Data MCP** independently cross-checked live USD spot quotes for all four supported assets and the daily SOL samples. [Docs MCP](https://docs.coingecko.com/ai-integration/docs-mcp) · [Agent Skill](https://docs.coingecko.com/ai-integration/agent-skill) · [Data MCP](https://docs.coingecko.com/ai-integration/mcp-server)

### Configure the hackathon Analyst key

Registered builders can request complimentary Analyst access by **12 December 2026, 23:59 UTC**. Add the issued key as `COINGECKO_API_KEY` in the server environment, set `COINGECKO_API_TIER=pro` and redeploy on Vercel. The hackathon access runs through 31 December. Atrial also supports a Demo key with `COINGECKO_API_TIER=demo`. [Analyst access form](https://tally.so/r/4arjxO) · [Hackathon listing](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/)

## How Solana is used

- **Wallet connection.** **Get started → Connect with wallet** opens Privy’s Solana wallet picker. Wallet sign-in uses a signed challenge to verify ownership. Care Fund, Receive, balance reads, Earn and transaction signing use the same active address. A linked external wallet takes precedence over the embedded wallet; when several external wallets are linked, one must be uniquely connected to identify the active address. For an account without a linked Solana wallet, Atrial automatically creates a user-owned embedded wallet through Privy. Open **Receive** to copy the active wallet’s full address or scan the QR code. [Privy wallet sign-in](https://docs.privy.io/authentication/user-authentication/login-methods/wallet) · [Wallet Standard](https://github.com/wallet-standard/wallet-standard)
- **On-chain balances.** The server checks that the configured RPC is Solana mainnet, reads confirmed SOL with `getBalance` and retrieves SPL balances with `getTokenAccountsByOwner`. Exact Solana mint addresses map USDC, USDT, JUP and wrapped SOL to their price IDs. Native and wrapped SOL are summed for valuation. Care Fund sends asset IDs to CoinGecko while Solana RPC handles the public wallet address. [Solana RPC](https://solana.com/developers/docs/rpc)
- **On phones.** For external wallet sign-in, use the wallet picker or open Atrial in the wallet’s in-app browser. **Open in Phantom** and **Open in Solflare** links are offered in the fallback wallet sign-in screen. After sign-in, Care Fund uses the active wallet automatically. [Phantom browse link](https://docs.phantom.com/phantom-deeplinks/other-methods/browse) · [Solflare browse link](https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse)

### Care Fund Earn

When enabled, the active wallet can lend eligible SOL, USDC and USDT through Jupiter Lend. Opt in for each asset, then use **Earn** or **Add** to enter an amount. When available, enable **Auto Earn approvals** for that asset to review new transfers while Care Fund is open. Each deposit, withdrawal, redemption and external send needs approval in the active wallet. Choose **Approve in wallet** on the transaction review. JUP Earn is unavailable; JUP can still be received and sent. The app displays recorded savings, available wallet assets and goal-allocated earning positions separately. [Protocol decision, controls and owner checklist](docs/care-fund-earn.md)

Atrial is not a bank and funds are not insured. APY varies, principal can lose value and redemption depends on the protocol and its liquidity.

## Run locally

Use Node.js 22.13+ on the 22.x release line, Node.js 24.x or Node.js 26 and newer. Start Docker and run the following from the repository root.

~~~sh
npm ci
npx --yes supabase@2.122.1 start -x studio,imgproxy,realtime,storage-api,edge-runtime,logflare,vector,supavisor,postgres-meta
npx --yes supabase@2.122.1 status
~~~

Copy the environment template to `.env.local`. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the local CLI output. The local anon key also works as the publishable key. Set `SUPABASE_SERVICE_ROLE_KEY` to the local service-role key for reminders, Privy and the browser tests. Add `-o env` to `status` for environment-formatted output. Keep `.env.local` out of source control. [Environment template](.env.example)

~~~sh
npm run dev
~~~

With local Supabase and no Privy app configured, open Atrial and select **Get started**. Enter a test address and choose **Continue with email**. Open the message in Mailpit, follow its link and choose **Continue** on the confirmation page. This sign-in path uses `next dev` and local HTTP URLs. Set `ATRIAL_LOCAL_INBOX_URL` if Mailpit uses a different loopback port. [Local Atrial](http://localhost:3000) · [Mailpit](http://localhost:54324)

For Google, X, wallet sign-in or the embedded Atrial wallet, configure a Privy development app and restart Next.js. Use the same browser origin as `NEXT_PUBLIC_SITE_URL`. [Privy setup](#privy-sign-in-and-wallet-export)

Apply new migrations on an existing local stack with `npx --yes supabase@2.122.1 migration up --local`.

### Run the local reminder worker

For in-app reminders, set `SUPABASE_SERVICE_ROLE_KEY` and a random `CRON_SECRET` in `.env.local`. Generate the secret with the following command.

~~~sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
~~~

After saving the secret, start the worker in a separate terminal while the app is running.

~~~sh
npm run reminders
~~~

For Web Push, also generate VAPID keys with `npx web-push generate-vapid-keys`, set the public and private keys and use a contact URL such as `mailto:you@example.com` for `VAPID_SUBJECT`. Restart the app and enable device push in **Notifications**.

### Configuration

| Variable | Purpose |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | Project API URL. |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Public API key for user-scoped requests. |
| SUPABASE_SERVICE_ROLE_KEY | Server-only key for the reminder scheduler, push queue and Privy-to-Supabase session exchange. |
| NEXT_PUBLIC_SITE_URL | Canonical app origin used for authentication links and API origin validation. |
| `NEXT_PUBLIC_PRIVY_APP_ID` | Public Privy App ID. The server also accepts `PRIVY_APP_ID`. |
| `PRIVY_APP_SECRET` | Server-only Privy app secret. A read-only app secret is sufficient. |
| `ATRIAL_LOCAL_INBOX_URL` | Optional loopback URL for the development email inbox. Defaults to `http://localhost:54324`. |
| SOLANA_RPC_URL | Server-side Solana mainnet-beta RPC URL. Atrial defaults to the official public endpoint. Use a dedicated mainnet endpoint with enough capacity for your deployment. |
| `COINGECKO_API_TIER` | `demo` or `pro`. Defaults to `demo`. |
| `COINGECKO_API_KEY` | Server-side CoinGecko key. Pro requires a key. Demo can use the public endpoint at its lower request limits. |
| NEXT_PUBLIC_VAPID_PUBLIC_KEY | Public key the browser uses to register a push subscription. |
| VAPID_PRIVATE_KEY | Server-only signing key for Web Push. |
| VAPID_SUBJECT | Contact URL for the push service, usually a mailto address. |
| CRON_SECRET | Random secret of at least 32 characters for the scheduler's Authorization header. |
| CARE_FUND_EARN_ENABLED, CARE_FUND_EARN_PAUSE_DEPOSITS | Begin or pause new Earn deposits. Partial withdrawals and redemptions stay available subject to the chain and protocol. |
| CARE_FUND_EARN_AUTO_APPROVALS, CARE_FUND_SEND_ENABLED | Enable per-asset opt-in approval prompts for future deposits and the user-signed external transfer flow. |
| CARE_FUND_MAX_SOL_ATOMS, CARE_FUND_MAX_USDC_ATOMS, CARE_FUND_MAX_USDT_ATOMS | Per-wallet per-asset Earn position caps in smallest units. Defaults limit new positions to 0.25 SOL, 25 USDC and 25 USDT. |
| ATRIAL_SUPPORT_EMAIL | Optional public support address shown alongside the maintainer’s X profile on Contact. |
| `E2E_BASE_URL`, `E2E_WALLET_ADDRESS` | Optional Playwright overrides for the loopback HTTP app origin and the public mainnet address with SOL used for live reads. |
| `E2E_WEB_PUSH` | Set to `1` to include the real browser push test. Requires Microsoft Edge, the reminder endpoint credentials and VAPID settings. |

## Architecture

- **Application.** Next.js App Router server components load the workspace through Supabase Auth. Server Actions validate mutations with Zod. Supabase sessions use HTTP-only cookies and the proxy refreshes them. The signed-in routes use private, uncached responses. CSS variables and Tailwind style responsive, accessible pages.
- **Care data.** PostgreSQL relationships connect each medicine, appointment, lab test and record to a care profile. Medication doses keep their scheduled instant and a snapshot of the dose details. The health timeline uses a security-invoker view over RLS-protected tables.
- **Sharing.** Owners create seven-day, single-use links for a dependant and send them to the named caregiver. The recipient signs in with the invited email verified on their account and explicitly accepts. The database checks the grant and verified email on reads and writes. Viewers can read records, managers can make care updates, and owners can remove either role. Notifications, subscriptions and Care Fund goals are scoped to their own account.
- **Dates.** First-time Privy sign-in supplies the device’s time zone when available. Profiles default to UTC when no zone is supplied. In Settings, search by country, city or IANA zone, or choose **Use device time zone**, then save. A dependant has a separate default in Family care. Saved schedules retain their own time zones, and recurring doses use local dates and times. During daylight-saving transitions, a skipped local time moves forward by the clock change and a newly entered repeated time uses its later occurrence. If two times map to the same instant for one medication plan, the scheduler creates a single dose. Medication plans begin tracking on the day they are entered. An unrecorded dose becomes missed after two hours and can be corrected by logging the dose. Schedule edits preserve elapsed doses and their original instructions. Refill notices are due at 9:00 AM in the plan’s time zone. PostgreSQL enforces the order of follow-up visits even when dates are edited.
- **Reminders.** The minute worker generates doses, creates due inbox reminders for profile owners and leases work from a PostgreSQL push queue. A notice follows the current schedule, and the inbox filters out cancelled or superseded reminders. Opening a notice selects its profile and opens the associated item. Stable event keys and a unique delivery row per device deduplicate retries. The worker skips delivery for settled or read events, backs off after temporary failures and discards expired subscriptions. Lock-screen alerts are generic and open the private inbox.
- **Care Fund.** PostgreSQL stores goal targets, due dates and the amounts users record as saved. A profile owner can keep one private goal per appointment or test, including for their dependants. PostgreSQL keeps the goal and clears its link if the care event is deleted. The portfolio endpoint requires a session and rate-limits requests by account. Privy stores linked wallet identities; live wallet connections are kept in client state. The Earn API verifies wallet ownership against the account, and its preferences and transaction history are scoped by user and wallet address.

### Privy sign-in and wallet export

1. Create an app in Privy and add the Atrial HTTPS origin to its allowed origins. Use a separate development app and allow `http://localhost:3000` for local testing. [Privy app setup](https://docs.privy.io/basics/get-started/dashboard/create-new-app)
2. Enable and save email, Google, X and external wallets in Privy’s Login Methods so each Atrial sign-in option can complete. [Privy login methods](https://docs.privy.io/basics/get-started/dashboard/configure-login-methods)
3. Set `NEXT_PUBLIC_PRIVY_APP_ID` and `PRIVY_APP_SECRET` together in your deployment. Apply the database migrations before deploying. Redeploy after setting the public App ID. [Privy app secrets](https://docs.privy.io/basics/get-started/dashboard/app-secrets)
4. Select **Get started** and choose **Continue with email**, **Continue with Google**, **Continue with X** or **Connect with wallet**. The wallet picker lists supported Solana wallets, including Phantom and Solflare. Open **Settings → Atrial wallet → Receive** to check your active address. Accounts without a linked Solana wallet receive an embedded wallet automatically; if setup fails, use **Retry wallet setup** in Settings. Care Fund loads the same active address and its balances automatically. [Privy wallet sign-in](https://docs.privy.io/authentication/user-authentication/login-methods/wallet)

Existing users with a confirmed Atrial email can verify that address using **Continue with email** to keep their original healthcare records. Sign in with the original Privy method if an account is already linked. In Settings, a signed-in user can verify a contact email for Family Care invitations or link an external Solana wallet to the same account.

Google profile photos use Privy’s OAuth token grant with your own Google OAuth credentials. After a Google sign-in, Atrial reads Google’s profile response, matches it to the linked identity and saves the photo URL. The workspace uses initials when a photo is unavailable. [Privy OAuth setup](https://docs.privy.io/authentication/user-authentication/login-methods/oauth) · [OAuth token grants](https://docs.privy.io/recipes/react/oauth-tokens)

Atrial verifies Privy access tokens on the server against Privy’s signing keys and matches their subject to a Supabase Auth UUID. A direct Privy email verification is required to claim a previously confirmed Atrial email. Wallet and X accounts can use a reserved internal Auth address until they verify a contact email. Family Care only accepts verified contact addresses. Supabase issues the application session and continues to enforce RLS on healthcare records. [Privy access tokens](https://docs.privy.io/authentication/user-authentication/access-tokens)

When the active wallet is embedded, **Settings → Atrial wallet → Advanced wallet options → Export private key** opens Privy’s user-owned Solana wallet export in an isolated dialog. The key stays inside Privy’s dialog. Only the signed-in owner can use the export flow. Linked external wallets use their own wallet provider’s recovery and export controls. [Privy wallet export](https://docs.privy.io/wallets/wallets/export)

## Deploy

1. Create a hosted Supabase project and apply the migrations in supabase/migrations. Use supabase link followed by supabase db push, or apply them in order through your migration pipeline.
2. Set the Supabase Auth Site URL to your HTTPS origin and allow the application's /auth/confirm redirect path for older confirmation links. Privy handles delivery of sign-in email codes. [Supabase Auth URL configuration](https://supabase.com/docs/guides/auth/redirect-urls)
3. Deploy the Next.js app with the variables above. Point NEXT_PUBLIC_SITE_URL to the production HTTPS origin. The included vercel.json works on Vercel Hobby. A full Node.js web service also supports the app. Complete the Privy setup above to enable passwordless sign-in and embedded wallets. [Next.js hosting](https://nextjs.org/docs/app/getting-started/deploying)
4. Schedule the reminder worker using Supabase Cron or another HTTPS scheduler. Send `GET /api/cron/notifications` every minute with `Authorization: Bearer <CRON_SECRET>`.
5. Use a production Solana mainnet endpoint and add a CoinGecko key with the right tier for your traffic. Set the VAPID keys and contact address. Enable push from Notifications in a supported HTTPS browser. On supported iOS versions, add Atrial to the Home Screen and launch it from there.
6. Verify that the cron endpoint returns HTTP 200, a due reminder reaches the private inbox, and a subscribed device receives the generic alert. Monitor the worker response counts and upstream failures in your deployment logs.

### Schedule reminders on Supabase

Enable Cron and the `pg_net` extension on the hosted Supabase project. Store the app's HTTPS reminder endpoint in Vault as `atrial_cron_url` and the matching `CRON_SECRET` as `atrial_cron_secret`. Use your stable production domain for the endpoint. Then run the following in the Supabase SQL Editor. [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) · [Supabase Vault](https://supabase.com/docs/guides/database/vault)

~~~sql
select cron.schedule('atrial-notifications', '* * * * *', $$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'atrial_cron_url'),
    headers := jsonb_build_object('Authorization', 'Bearer ' || (
      select decrypted_secret from vault.decrypted_secrets where name = 'atrial_cron_secret'
    )),
    timeout_milliseconds := 65000
  );
$$);
~~~

Check the HTTP result in `net._http_response`. Cron records whether it queued the HTTP request. A successful delivery to the app also has an HTTP 200 response. [Supabase pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)

## Test

Start local Supabase and set the project URL, publishable key, service-role key and `CRON_SECRET` as described in the local setup. Playwright creates disposable accounts and calls the reminder endpoint directly. [Local setup](#run-locally)

~~~sh
npm run check
npx --yes supabase@2.122.1 test db
npx playwright install chromium
npm run test:e2e
npm run build
~~~

The unit suite covers dates and DST, validation, mint aggregation, valuation, quote age, chart ranges, goal coverage and Privy token verification. pgTAP verifies RLS, Privy account ownership, caregiver grants and revocation, linked goal ownership and uniqueness, follow-up ordering, dose history and reminder deduplication, leasing and retry. Playwright uses disposable accounts in local Supabase and exercises the healthcare workflows, linked goals, reminder links and responsive navigation. Its Wallet Standard fixture connects a public address and calls the configured Solana RPC and CoinGecko REST API for balances, valuation and historical goal coverage. Playwright starts a production build by default and reuses an existing local server outside CI.

With a configured Privy development app, select **Get started** to test email-code sign-in and the enabled OAuth providers. Verify that the same linked identity returns to the same Atrial account, the Solana address appears in Settings, the export dialog opens, and Care Fund loads that address’s balances. [Privy test accounts](https://docs.privy.io/recipes/using-test-accounts)

With Microsoft Edge and the configured VAPID pair, set `E2E_WEB_PUSH=1` in `.env.local` and run `npm run test:e2e -- -g "receives real Web Push"`. This test registers a browser subscription, runs the authenticated reminder worker, checks the actual notification payload and disables the subscription again.

## Production walkthrough on desktop and phone

Use the deployed HTTPS URL, example care records, two email accounts you can verify and a Solana wallet with a supported mainnet asset. Use separate browser profiles for the owner and caregiver. [Open Atrial](https://atrial-6j5s.vercel.app/)

1. On a clean browser profile, choose **Get started → Continue with email**. Enter the code from Privy and check that the dashboard opens. In **Settings → Atrial wallet → Receive**, check the full Solana address and Copy address. For an embedded wallet, open **Advanced wallet options → Export private key** and close the dialog at the prompt. Keep that screen out of recordings.
2. Under **Settings → Account**, expand **Link sign-in methods** and choose **Link Solana wallet**. Approve the wallet challenge, sign out, then choose **Get started → Connect with wallet**. Confirm the original care profile is still there and **Receive** shows the linked external wallet’s address in Settings and Care Fund. With Google and X enabled, use each method in its own clean browser session to verify the provider returns to Atrial.
3. In **Family care**, add a sample dependant and open **Manage caregiver access**. Enter the second account’s email, select **Can manage care**, create an invitation link and copy it. On the other device, open the link, sign in with the invited email and accept. Check that the manager can update a sample care item. Reopen the link to check that it shows the accepted state. Use **Can view care** for a separate read-only invitation. Another address should see no shared profile.
4. On the phone, open **Notifications → Enable device push** and allow notifications. On iOS, add Atrial to the Home Screen and launch it there first. Schedule an appointment for an hour from now with **Remind me** set to **2 hours before**. After the next worker tick, open the generic alert and then the inbox item. It should open the appointment for the correct profile.
5. On the appointment, choose **Plan cost**, enter an example USD target and record an amount saved. Open the personal dashboard and verify that it shows the goal and saved amount. In Care Fund, check the active wallet’s balance, price timestamp and estimated coverage. Switch the chart from 30 to 7 days to update the comparison. Edit the recorded savings and verify that this changes the goal independently of the wallet balance.
6. Open **Receive** to fund the active wallet. With Earn and Send enabled, opt in to an eligible asset, review an Earn deposit and choose **Approve in wallet**. Check the transaction status and earning balance. Use **Send** for an available asset to transfer to a different Solana address, confirm the destination twice and verify the transaction on Explorer. Partial withdrawals and full redemptions have a separate [owner checklist](docs/care-fund-earn.md#tiny-amount-owner-check).

## Three-minute hackathon demo

| Time | Show |
| --- | --- |
| 0:00–0:45 | Sign in and show the $100 eye exam: the appointment, its reminder, the caregiver who can see the care profile and the $75 left to save. |
| 0:45–1:45 | Open a goal linked to a sample appointment. Show a connected Solana wallet’s current CoinGecko quote and switch the coverage chart from 30 to 7 days. |
| 1:45–2:40 | In Care Fund, show the funded active wallet, approve an eligible Earn deposit in that wallet and show its earning balance. Open Send to show the destination review, or show a completed transfer on Explorer. |
| 2:40–3:00 | Show **Get started** and share the link to the live app. |

Upload the video to YouTube, Loom or X and verify that it opens from a signed-out browser. The track closes on **15 December 2026 at 23:59 UTC**. [Submission instructions](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/)

## What's next

**Care Fund deposits and withdrawals.** I’ll add local payment methods and Stripe where supported, so people can set money aside for a visit and withdraw it in their own currency without needing to know how crypto works.

The web app is live. I will launch Atrial in the **Solana Mobile dApp Store**, **Google Play Store** and **Apple App Store**.

- **Solana Mobile dApp Store.** Test a signed Android build on Seeker. Open a reminder, find its appointment and compare a Solana wallet’s value with the linked Care Fund goal.
- **Google Play Store.** Run a closed Android test on a wider range of phones and prepare the listing and data disclosures.
- **Apple App Store.** Use TestFlight to check reminders, invitation links and account management on iPhone before submitting for review.

After the store launches, I’ll introduce Atrial to a broader community of people managing their own care and family caregivers. A short demo will show a scheduled eye exam, who can view the care schedule and the $75 left to save. I’ll share it through caregiver and patient-support groups, community health organisers and the Solana Mobile community. Live walkthroughs will give people a chance to schedule their first visit or medication and tell me where setup needs work. [Launch roadmap](roadmap.md) · [Open Atrial](https://atrial-6j5s.vercel.app/)

## Photo credit

The landing and authentication photograph is by [Daiga Ellaby on Unsplash](https://unsplash.com/photos/3LbpZo8MG8A), used under the [Unsplash License](https://unsplash.com/license).
