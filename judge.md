# Atrial judge guide

Start with a $100 eye exam. Atrial puts the appointment, its reminder, the people helping with care and the amount left to save in the same workspace. The public demo opens without an account or wallet and uses sample records and simulated approvals. [Open the judge demo](https://atrial-6j5s.vercel.app/demo)

## Three-minute walkthrough

1. Open **Care overview**. Maya’s morning vitamin is marked Taken, her eye exam is Scheduled, and her annual blood test is Completed.
2. Open **Family care** and expand **Sample caregiver access**. Sam can view Jordan’s care profile. Maya manages invitations and can remove access. In **Care Fund**, the sample eye exam has a $100 target, $25 recorded saved and $75 left to save.
3. In **Simulated Care Fund Earn**, choose **Opt in to USDC Earn** and **Add USDC**. Enter `0.5` in **Amount (USDC)**, choose **Review transaction**, then **Approve simulation**. Wait for **Simulated · confirmed**. The sample earning position now shows `10.5 USDC`.
4. Choose **Withdraw USDC**, enter `2`, review and approve the simulation. The position shows `8.5 USDC`. The eye exam’s recorded savings still show $25.

To see how Atrial handles a failed approval, check **Simulate a failed transaction on the next approval** and repeat the withdrawal with `1` USDC. The transaction shows **Simulated · failed** and the position stays at `8.5 USDC`.

## Where CoinGecko fits

In the signed-in app, **Plan cost** on an appointment or test opens a savings goal with the visit name and date already filled in. Solana RPC reads confirmed wallet balances. CoinGecko supplies the USD prices Atrial uses to estimate how much those holdings could cover. [Plan cost walkthrough](docs/media/plan-care-expense.gif)

Switch between 7, 30 and 90 days to see how often today’s holdings would have covered that goal at historical prices. Atrial shows quote timestamps and withholds the full estimate when a supported holding has a missing or stale spot price. The user enters recorded savings separately. [Live market data walkthrough](docs/media/care-fund-market-history.gif) · [CoinGecko integration](README.md#how-coingecko-api-is-used)

## Run Atrial on Solana mainnet

### Use the hosted app

1. Select **Get started** and choose email, Google, X or **Connect with wallet**. Create an appointment with sample care details and choose **Plan cost** to link a savings goal. Use a $100 target and record $25 saved to recreate the eye exam example. [Open Atrial](https://atrial-6j5s.vercel.app/)
2. In **Care Fund → Solana wallet comparison**, select the connect button for a Wallet Standard wallet such as Phantom or Solflare. Use an address that holds SOL, USDC, USDT or JUP to see a USD estimate. This comparison reads confirmed mainnet balances without submitting a transaction. On a phone, use **Open in Phantom** or **Open in Solflare** when offered.
3. Check **Estimated wallet value**, the price timestamps and the goal’s wallet-only coverage. In **Portfolio market history**, switch **Chart range** from **30 days** to **7 days**. Then choose **Disconnect** and check that the goal still shows the amount you recorded as saved.

### Run locally against mainnet

Use a supported Node.js version and Docker. Run these commands from the repository root to install dependencies and start local Supabase. [Local setup](README.md#run-locally)

```sh
npm ci
npx --yes supabase@2.122.1 start -x studio,imgproxy,realtime,storage-api,edge-runtime,logflare,vector,supavisor,postgres-meta
npx --yes supabase@2.122.1 migration up --local
npx --yes supabase@2.122.1 status
```

Use `.env.example` to create `.env.local`. Fill in the Supabase URL, publishable key and service-role key from the local stack. The database and test care records stay local while the wallet comparison reads Solana mainnet. [Environment template](.env.example)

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
