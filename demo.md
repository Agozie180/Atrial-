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
