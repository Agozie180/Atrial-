# Atrial

**Your health. Your schedule. Your peace of mind.**

Atrial is a private healthcare organiser for daily medication, hospital visits, lab tests and family care. **Care Fund is a core feature of Atrial.** Create healthcare savings goals and connect a Solana wallet if you want a read-only estimate powered by CoinGecko. Atrial was built for the [Solana Long Tail Consumer Apps with CoinGecko Data hackathon](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/).

[Open the live Atrial app](https://atrial-6j5s.vercel.app/)

## What you can do

| Workspace | Features |
| --- | --- |
| **Overview** | See today's doses, upcoming visits and tests, unread reminders and completed activity for the selected care profile. |
| **Medications** | Set dosage instructions, daily or custom days, multiple dose times, treatment dates, advance reminders and refill dates. Check today or the next seven days, log doses as taken or skipped and review missed doses in the history. |
| **Appointments** | Save hospital, doctor, location and visit details. Schedule a reminder, record completion and link a later follow-up to the original appointment. |
| **Medical tests** | Schedule labs, save preparation and result notes, mark completion and review past tests. |
| **Health timeline** | Filter a chronological history of healthcare activity and add dated care notes, symptoms, diagnoses and procedures. |
| **Family care** | Create separate dependant profiles. Invite a verified email to view or manage one profile, then revoke access from Family care. The invitation is a link the owner can copy and share. |
| **Notifications** | Read reminders in the app, open the original dose, plan, visit or test, and enable Web Push on a supported device. |
| **Settings** | Manage your profile, link Privy, view your embedded Solana address and export its key through Privy’s wallet dialog. |
| **Care Fund** | Create and edit USD savings goals without connecting a wallet. Use your embedded Atrial wallet or connect Phantom, Solflare or another Solana Wallet Standard wallet to see confirmed mainnet balances, CoinGecko prices, portfolio market charts and goal coverage. |

## Run locally

Use Node.js 22 or later, npm and a running Docker daemon. The repository targets Supabase CLI 2.122.1 for the included local configuration.

~~~sh
npm ci
npx --yes supabase@2.122.1 start -x studio,imgproxy,realtime,storage-api,edge-runtime,logflare,vector,supavisor,postgres-meta
npx --yes supabase@2.122.1 status
~~~

Copy [the environment template](.env.example) to .env.local. Use the API URL and publishable key shown by the local Supabase CLI. The CLI can also print environment-formatted values using the status command with -o env. The legacy anon key works as the publishable key for local development. Use the service-role key for the reminder worker. Keep .env.local out of source control.

~~~sh
npx web-push generate-vapid-keys
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
~~~

Set the VAPID key pair and CRON_SECRET in .env.local. Use your email address for VAPID_SUBJECT as a mailto URL. Start the app and the local reminder worker in separate terminals.

~~~sh
npm run dev
npm run reminders
~~~

Configure a Privy development app using the steps below. Open [Atrial](http://localhost:3000) and sign in with a Privy method or a Solana wallet. Use the same browser hostname and port as NEXT_PUBLIC_SITE_URL.

To apply new migrations to an existing local stack, run npx --yes supabase@2.122.1 migration up --local.

### Configuration

| Variable | Purpose |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | Project API URL. |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Public API key for user-scoped requests. |
| SUPABASE_SERVICE_ROLE_KEY | Server-only key for the reminder scheduler, push queue and Privy-to-Supabase session exchange. |
| NEXT_PUBLIC_SITE_URL | Canonical app origin used for authentication links and API origin validation. |
| NEXT_PUBLIC_PRIVY_APP_ID | Public Privy App ID. Atrial also accepts this as PRIVY_APP_ID. |
| PRIVY_APP_SECRET | Server-only Privy app secret. A read-only app secret is sufficient. |
| SOLANA_RPC_URL | Server-side Solana mainnet-beta RPC URL. Atrial defaults to the official public endpoint. Use a dedicated mainnet endpoint with enough capacity for your deployment. |
| COINGECKO_API_TIER | demo or pro. Defaults to demo. |
| COINGECKO_API_KEY | Server-side CoinGecko key. Pro requires a key. Demo can use the publicly accessible endpoint with lower limits. |
| NEXT_PUBLIC_VAPID_PUBLIC_KEY | Public key the browser uses to register a push subscription. |
| VAPID_PRIVATE_KEY | Server-only signing key for Web Push. |
| VAPID_SUBJECT | Contact URL for the push service, usually a mailto address. |
| CRON_SECRET | Random secret of at least 32 characters for the scheduler's Authorization header. |
| E2E_BASE_URL, E2E_WALLET_ADDRESS | Optional Playwright overrides for the app and a funded public mainnet address. |
| E2E_WEB_PUSH | Set to `1` to include the real browser push test. Requires Microsoft Edge and the configured reminder worker and VAPID keys. |

## Architecture

- **Application.** Next.js App Router server components load the workspace through Supabase Auth. Server Actions validate mutations with Zod. Supabase sessions use HTTP-only cookies and the proxy refreshes them. The signed-in routes use private, uncached responses. CSS variables and Tailwind style responsive, accessible pages.
- **Care data.** PostgreSQL relationships connect each medicine, appointment, lab test and record to a care profile. Medication doses keep their scheduled instant and a snapshot of the dose details. The health timeline uses a security-invoker view over RLS-protected tables.
- **Sharing.** The database checks profile access on reads and writes. Owners share dependant profiles using seven-day invitations bound to the invitee's verified email. Viewers can read records and managers can make care updates. The owner controls access. Notifications, subscriptions and Care Fund goals are scoped to their own account.
- **Dates.** A care profile provides the default IANA time zone. Each schedule retains its time zone, and recurring doses use local dates and times. During daylight-saving transitions, a skipped local time moves forward by the clock change and a repeated time uses its later occurrence. If two times map to the same instant for one medication plan, the scheduler creates a single dose. Medication plans begin tracking on the day they are entered. An unrecorded dose becomes missed after two hours and can be corrected by logging the dose. Schedule edits preserve elapsed doses and their original instructions. Refill notices are due at 9:00 AM in the plan’s time zone. PostgreSQL enforces the order of follow-up visits even when dates are edited.
- **Reminders.** The minute worker generates doses, creates due inbox reminders for profile owners and leases work from a PostgreSQL push queue. A notice follows the current schedule, and the inbox filters out cancelled or superseded reminders. Opening a notice selects its profile and opens the associated item. Stable event keys and a unique delivery row per device deduplicate retries. The worker skips delivery for settled or read events, backs off after temporary failures and discards expired subscriptions. Lock-screen alerts are generic and open the private inbox.
- **Care Fund.** The home site and healthcare workspace work independently of the wallet. Wallet Standard discovers compatible Solana wallets and requests only a public account connection. The app keeps the connected address in client state and requests confirmed SOL and SPL balances over Solana RPC. CoinGecko requests run on the server and are cached by asset and period. The portfolio endpoint requires a session and rate-limits requests by account.

### Market data and valuation

Atrial supports native SOL and wrapped SOL, USDC, USDT, and JUP. SPL balances are aggregated by the exact supported mint. The app multiplies each confirmed balance by the corresponding USD price to estimate the portfolio's value. Each goal's coverage is the estimated wallet value divided by its own target amount. The same balance is compared with each goal individually.

The 7-, 30- and 90-day charts value the wallet’s current quantities using CoinGecko daily historical prices for completed UTC days. Atrial calculates a point when each held asset has a price for that date. Switching ranges uses the data already loaded for the connected wallet. When a current market price is missing, the app still shows confirmed balances and the subtotal for priced positions.

- Wallet discovery and account lifecycle follow the [Wallet Standard](https://github.com/wallet-standard/wallet-standard).
- On phones, Care Fund offers links that open the configured HTTPS site in the wallet’s in-app browser. Sign in to Atrial there and connect the wallet. [Phantom browse link](https://docs.phantom.com/phantom-deeplinks/other-methods/browse) · [Solflare browse link](https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse)
- On-chain reads use [Solana mainnet RPC](https://solana.com/docs/rpc).
- Asset names and spot data use [CoinGecko markets](https://docs.coingecko.com/reference/coins-markets). Daily history uses the [CoinGecko market chart endpoint](https://docs.coingecko.com/reference/coins-id-market-chart).

### Privy sign-in and wallet export

1. Create an app in Privy and add the Atrial HTTPS origin to its allowed origins. Use a separate development app and allow `http://localhost:3000` for local testing. [Privy app setup](https://docs.privy.io/basics/get-started/dashboard/create-new-app)
2. Enable and save email, Google, X and external wallets in Privy’s Login Methods. To enable Apple on a new app, enter the Apple Service ID, Team ID, Key ID and signing key before saving. Privy’s live settings determine which methods appear. [Privy login methods](https://docs.privy.io/basics/get-started/dashboard/configure-login-methods)
3. Set `NEXT_PUBLIC_PRIVY_APP_ID` and `PRIVY_APP_SECRET` together in your deployment. Apply the database migrations before deploying. Redeploy after setting the public App ID. [Privy app secrets](https://docs.privy.io/basics/get-started/dashboard/app-secrets)
4. Choose **Continue with Privy** for email or social sign-in, or **Sign in with a Solana wallet** for Phantom, Solflare and compatible wallets. Privy creates an embedded Solana wallet during sign-in. Open **Settings → Atrial wallet** to check the address, or select **Use Atrial wallet** in Care Fund to load balances. [Privy wallet sign-in](https://docs.privy.io/authentication/user-authentication/login-methods/wallet)

Existing users with a confirmed Atrial email can verify that address using **Continue with Email** to keep their original healthcare records. Sign in with the original Privy method if an account is already linked. In Settings, a signed-in user can verify a contact email for Family Care invitations or link an external Solana wallet to the same account.

Atrial verifies Privy access tokens on the server against Privy’s signing keys and matches their subject to a Supabase Auth UUID. A direct Privy email verification is required to claim a previously confirmed Atrial email. Wallet and X accounts can use a reserved internal Auth address until they verify a contact email. Family Care only accepts verified contact addresses. Supabase issues the application session and continues to enforce RLS on healthcare records. [Privy access tokens](https://docs.privy.io/authentication/user-authentication/access-tokens)

**Settings → Atrial wallet → Advanced wallet options → Export private key** opens Privy’s user-owned Solana wallet export in an isolated dialog. The key stays inside Privy’s dialog. Only the signed-in owner can use the export flow. [Privy wallet export](https://docs.privy.io/wallets/wallets/export)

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

~~~sh
npm run check
npx --yes supabase@2.122.1 test db
npx playwright install chromium
npm run test:e2e
npm run build
~~~

The unit suite covers date and DST handling, validation, mint aggregation, valuations, chart ranges, goal coverage and Privy token verification. The pgTAP suite exercises RLS, Privy account ownership and email claims, caregiver grants and revocation, follow-up ordering, dose history, and reminder deduplication, leasing and retry. Playwright starts a production build by default and can reuse a running local server outside CI. It uses local Supabase to test session creation, scheduling, reminder links, timeline, caregiver access and responsive navigation. Its Wallet Standard fixture registers a public address and calls the real Solana RPC and CoinGecko endpoints for balance, valuation and chart assertions. Playwright uses a local service key to create and clean up temporary accounts.

With a configured Privy development app, test an email-code sign-in and the enabled OAuth providers from the sign-in screen. Verify that the same linked identity returns to the same Atrial account, the Solana address appears in Settings, the export dialog opens, and Care Fund loads that address’s balances. [Privy test accounts](https://docs.privy.io/recipes/using-test-accounts)

With Microsoft Edge and the configured VAPID pair, set `E2E_WEB_PUSH=1` in `.env.local` and run `npm run test:e2e -- -g "receives real Web Push"`. This test registers a browser subscription, runs the authenticated reminder worker, checks the actual notification payload and disables the subscription again.

## Hackathon demo

1. Sign in with Privy or a Solana wallet and schedule a medication. Mark a dose taken and find it in the timeline.
2. Schedule a hospital visit and a lab test. Give the visit an advance reminder that is already due. Open the reminder from the inbox and confirm it leads to the visit. Mark the visit complete and add a follow-up.
3. Create a dependant and accept a viewing invitation using a separate verified account. Check that the shared profile is visible to that account and test revocation.
4. Create a Care Fund goal, then connect Phantom, Solflare or another Wallet Standard wallet with supported mainnet assets. Check the on-chain quantities, CoinGecko prices and how much of the goal those assets could cover. Change the chart range and disconnect. The goal remains available.
5. Enable device reminders on a supported browser. Schedule another appointment with its reminder already due. Wait for the next worker tick and open the generic alert to check the private inbox.

The listing requests a live app or demo link, a public GitHub repository and a publicly viewable demo video of up to three minutes. Registered builders can use a CoinGecko Analyst key with `COINGECKO_API_TIER=pro`. [Superteam Earn listing](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/)

## Photo credit

The landing and authentication photograph is by [Daiga Ellaby on Unsplash](https://unsplash.com/photos/3LbpZo8MG8A), used under the [Unsplash License](https://unsplash.com/license).
