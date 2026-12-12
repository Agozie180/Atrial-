# Atrial judge guide

Atrial runs on Solana mainnet. Start with a $100 eye exam: add the appointment, set its reminder, invite a caregiver to view or manage the care profile and record $25 saved toward the goal. This guide covers the hosted app, CoinGecko prices, Care Fund Earn, external sends and a local setup against mainnet.

On 12 December 2026, the owner reported successful funding, Earn use, a send to a different address and a manager invitation to another email. [Validation details](docs/audit-2026-12-10.md#12-december-2026-current-status)

## Where CoinGecko fits

In the signed-in app, **Plan cost** on an appointment or test opens a savings goal with the visit name and date already filled in. Solana RPC reads confirmed wallet balances. CoinGecko supplies the USD prices Atrial uses to estimate how much those holdings could cover. [Plan cost walkthrough](docs/media/plan-care-expense.gif)

Switch between 7, 30 and 90 days to see how often today’s holdings would have covered that goal at historical prices. Atrial shows quote timestamps and withholds the full estimate when a supported holding has a missing or stale spot price. The user enters recorded savings separately. [Live market data walkthrough](docs/media/care-fund-market-history.gif) · [CoinGecko integration](README.md#how-coingecko-api-is-used)

## Run Atrial on Solana mainnet

### Use the hosted app

1. Select **Get started** and choose email, Google, X or **Connect with wallet**. Create an appointment with sample care details and choose **Plan cost** to link a savings goal. Use a $100 target and record $25 saved to recreate the eye exam example. [Open Atrial](https://atrial-6j5s.vercel.app/)
2. Open **Care Fund → Your Solana wallet**. The app loads the active address used by Settings, Receive and Earn automatically. Open **Receive** to copy the address or fund it with SOL, USDC, USDT or JUP. A linked external wallet is used when active; an account without a linked Solana wallet gets an embedded wallet automatically. Reading balances and prices requires no transaction signature.
3. Check **Estimated wallet value**, the price timestamps and the goal’s wallet-only coverage. In **Portfolio market history**, switch **Chart range** from **30 days** to **7 days**. Edit the goal’s recorded savings and check that the wallet estimate remains a separate figure.
4. In **Family care**, add a dependant and open **Manage caregiver access**. Enter the caregiver’s email, choose **Can manage care** or **Can view care** and share the invitation link. The recipient signs in with that verified email and accepts the role. Managers can update care records; viewers have read access.
5. When Care Fund Earn is enabled, opt in for eligible SOL, USDC or USDT, review a deposit and choose **Approve in wallet**. Each deposit, withdrawal, redemption and external send needs approval in the active wallet. When Send is enabled, use **Send** for an available supported asset, enter and confirm the destination address, then check the completed transfer on Explorer. JUP supports Receive and Send; JUP Earn is unavailable. [Mainnet Earn owner check](docs/care-fund-earn.md#tiny-amount-owner-check)

### Run locally against mainnet

Use a supported Node.js version and Docker. Run these commands from the repository root to install dependencies and start local Supabase. [Local setup](README.md#run-locally)

```sh
npm ci
npx --yes supabase@2.122.1 start -x studio,imgproxy,realtime,storage-api,edge-runtime,logflare,vector,supavisor,postgres-meta
npx --yes supabase@2.122.1 migration up --local
npx --yes supabase@2.122.1 status
```

Use `.env.example` to create `.env.local`. Fill in the Supabase URL, publishable key and service-role key from the local stack. The database and test care records stay local while Care Fund reads Solana mainnet. [Environment template](.env.example)

```dotenv
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<local publishable key>
SUPABASE_SERVICE_ROLE_KEY=<local service-role key>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
COINGECKO_API_TIER=demo
```

You can use a dedicated Solana mainnet RPC and set `COINGECKO_API_KEY` to your CoinGecko Demo key. [Configuration reference](README.md#configuration)

Run `npm run dev` and open `http://localhost:3000`. With local Supabase and no Privy app configured, select **Get started**, enter a test address and choose **Continue with email**. Follow the link from Mailpit and choose **Continue** on the confirmation page. Then follow the hosted walkthrough from the point where you create an appointment. [Local Mailpit inbox](http://localhost:54324)

For Privy sign-in or the embedded wallet, set `NEXT_PUBLIC_PRIVY_APP_ID` and `PRIVY_APP_SECRET` for a development Privy app, allow `http://localhost:3000` in Privy and restart Next.js. [Privy setup](README.md#privy-sign-in-and-wallet-export)

The repository also has a browser test that uses a public Solana address for live balance and price reads. It creates a disposable local Supabase account and registers a test wallet through Wallet Standard. Set `E2E_WALLET_ADDRESS` to override the test’s default address with another public mainnet address that holds SOL. [Browser test setup](README.md#test)

```sh
npx playwright install chromium
npm run test:e2e -- --grep "a Wallet Standard connection reads live Solana balances and CoinGecko market history"
```

For reviewers specifically evaluating real Jupiter Lend deposits and redemptions, the Earn runbook covers the dedicated mainnet wallet setup and transaction checks. [Mainnet Earn owner check](docs/care-fund-earn.md#tiny-amount-owner-check) · [Launch roadmap](roadmap.md)
