# Atrial launch roadmap

Atrial is live on the web. I’ll launch it on the Solana Mobile dApp Store, Google Play Store and Apple App Store. Before each submission, test one routine on the target devices. Add a visit, open its reminder, share the care profile and check the amount left to save. [Open Atrial](https://atrial-6j5s.vercel.app/)

The web baseline includes owner-reported funding, Earn use, a send to another address and a Family care manager invitation as of 12 December 2026. Store and device testing remains part of the rollout below. [Validation details](docs/audit-2026-12-10.md#12-december-2026-current-status)

## Care Fund deposits and withdrawals

I’ll add a way to move money into and out of Care Fund in local currency using local payment providers and Stripe where supported. People will be able to use familiar payment methods without learning how to buy or sell crypto.

For example, someone saving for an eye exam could deposit a little each week and withdraw the money to their bank account before the appointment. I’ll show the exchange rate, fees and amount they’ll receive before they confirm. Recording savings will remain separate from moving money.

## Solana Mobile dApp Store

Start with a signed Android build on Seeker. Test first sign-in, returning from a compatible Solana wallet, and opening a caregiver invitation or reminder when Atrial is closed. Show a visit linked to a Care Fund goal in the store listing so people can see where the wallet comparison fits. Submit the tested build through the publisher portal. [Solana Mobile publishing guide](https://docs.solanamobile.com/dapp-store/submit-new-app)

## Google Play Store

Run a closed Android test on phones outside the Solana Mobile lineup. Test email sign-in and creating a medication schedule, appointment and savings goal. Complete Play Console’s Data safety, Health apps and Financial features declarations for the version going to review. [Closed testing](https://support.google.com/googleplay/android-developer/answer/9845334) · [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469) · [Health apps](https://support.google.com/googleplay/android-developer/answer/14738291) · [Financial features](https://support.google.com/googleplay/android-developer/answer/13849271)

## Apple App Store

Use TestFlight to check the same care routine on an iPhone, including reminder delivery and account deletion. Prepare App Privacy disclosures and a review account with sample care records. Review the sign-in, wallet and Earn flows against Apple’s guidelines before choosing the features for submission. [TestFlight](https://developer.apple.com/testflight/) · [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

## Introduce Atrial to a broader community

During closed testing, invite family caregivers and people who manage recurring medications or visits to add one upcoming care item. Follow up after the scheduled reminder to find out whether it arrived and opened the right record.

After the store launches, publish a short eye exam walkthrough and put all three install links alongside the live app. Share the walkthrough with caregiver and patient-support groups, community health organisers and Solana Mobile users. Use a Seeker recording to show the Care Fund wallet comparison. In live demos, help people set up their first appointment or medication and collect feedback through Atrial’s contact page. [Open Atrial](https://atrial-6j5s.vercel.app/) · [Contact Atrial](https://atrial-6j5s.vercel.app/contact)

Track how many users add a first care item, return within seven days and accept a caregiver invitation. Use event counts and voluntary feedback to decide what to fix, then share the improvements with the communities that tried Atrial.

### Launch message

> Coordinating a family member’s next visit? Add it to their Atrial care profile, share the schedule with another caregiver and see how much is left to set aside. [Open Atrial](https://atrial-6j5s.vercel.app/)
