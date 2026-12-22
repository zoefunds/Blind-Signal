# Installed-wallet acceptance on Stellar Testnet

This checklist closes only the cases actually completed with an installed wallet. The [acceptance matrix](ACCEPTANCE.md) remains authoritative. Never paste a seed phrase, secret key, encrypted snapshot, or signed envelope into an issue, chat, browser form, or public evidence file.

The [installed Varial buyer purchase for job #51](evidence/ui/installed-varial-purchase-job-51-2026-12-17.json) completed the Testnet buyer signing, hosted provider settlement, and independent receipt portion of U03. The remaining U03 provider-wallet approval and N02/N04/U02/U05 manual cases below are still open.

## Preparation

1. Use the deployed [BlindSignal app](https://blind-signal.vercel.app/) in Chrome with the official [Varial wallet](https://varialwallet.com/) (formerly Freighter). Select **Stellar Testnet** inside Varial. Record only the public G-address. The legacy `@stellar/freighter-api` transport remains compatible with Varial; the installed Varial journey is the wallet acceptance target.
2. Open [onboarding](https://blind-signal.vercel.app/onboarding) and connect the wallet. If the account has no XLM, use the app's Testnet Friendbot action and confirm the resulting account on Horizon. Check the official Circle Testnet USDC issuer and trustline before sending any test funds. After the wallet signs, review the saved transaction and click **Submit signed trustline on Testnet** separately. Friendbot provides XLM, not USDC.
3. Keep the official USDC balance at zero until the U02 insufficient-funds check has been recorded. Only after that check and a separately reviewed decision to resume financial testing, obtain at least 1.0 **testnet** USDC in this wallet from Circle's faucet or a dedicated Testnet account. Verify the classic trustline and balance against the pinned asset in [the deployment manifest](../deployments/testnet.json). Never use mainnet funds.
4. Check the [live demo preflight](https://blind-signal.vercel.app/demo) and [API readiness](https://blind-signal-api.vercel.app/readyz). If the index is stale, the provider is offline, or the service snapshot is stale, record the degraded state and wait for a fresh authoritative quote; do not claim settlement.

## Next session order

1. Record the new user-controlled Testnet public address and verify it differs from the historical installed buyer and all local automation identities. The user keeps all wallet secrets; do not import this account into local test scripts.
2. Complete network refusal and connection/reconnection checks without requesting a transaction signature. If a named network is unavailable in the installed wallet, record that limitation rather than claim it passed.
3. Review the exact official Circle trustline transaction separately with the owner. Signing and submission are separate actions. A disappearing prompt or unexpected returned signature stops the session; reconcile the original hash before proceeding.
4. With the trustline confirmed and official USDC still zero, verify the insufficient-funds guard requests no signature. Only then arrange official Testnet USDC for subsequent approved financial cases.
5. Review the remaining cancellation, purchase, timeout/refund and provider steps with the owner one at a time. Capture the saved hash before submission and reconcile it before another intent.

The user supplied fresh public address `GBGEDUWQXKYB5P5T7PB6Z46J3B4LH4M27CXQG4U3T7ZX2MA4C6D7PMSC`. It did not match a stored local automation identity. Horizon subsequently confirmed account creation at ledger 6380613 with 10,000 test XLM and no USDC trustline. The user confirmed successful installed-wallet connection on Testnet on December 22; this is user-reported evidence, without direct browser observation. This is preparation for a new isolated session, not evidence that job #52 is explained or that any remaining acceptance case has passed. The financial-test pause remains in force until the owner and operator review the isolated signing path.

For provider registration, enter a public provider name and description in the studio. Review the provider address and public profile hash before signing. For updates, also review the preserved active/inactive flag. After confirmation, compare the on-chain metadata hash with the immutable metadata document and indexed directory profile. An API save alone does not publish a profile. A signed transaction restored after reload must show the same hash and availability, independent of current form values.

## Cases to execute

| Acceptance IDs | Installed-wallet action | Required public evidence |
|---|---|---|
| N02 | Switch Varial to Mainnet, then Futurenet. Attempt to enter a Testnet write flow and verify the app rejects before requesting a transaction signature. Return to Testnet. | Wallet network shown, app error, zero new Testnet job/transaction hashes. No Mainnet or Futurenet broadcast. |
| N04 | With a fresh Testnet account lacking the Circle USDC trustline, use onboarding to create the exact issuer trustline. Reload and verify its confirmed Horizon state. | Public address, trustline transaction hash and ledger, issuer, before/after trustline state. XLM Friendbot hash if used. |
| U02 | With zero official USDC, reach purchase review and verify the funding guard. With enough test USDC, decline one wallet signature, then retry the same service with a new reviewed quote. | Pre-sign error, rejection state, no hash for rejected intent; later approved intent has one saved hash. Do not use a fake-USDC asset. |
| U03 | Buy one inventory or revenue threshold through [the marketplace](https://blind-signal.vercel.app/marketplace) for 0.50 official test USDC. Approve the exact amount/contract in Varial. Follow the pending job to a confirmed proof settlement and independently verify its public receipt. | Funding and settlement hashes/ledgers, immutable service/snapshot/threshold/amount, public proof digest, SDK or receipt verification, buyer/provider/treasury balance deltas. An installed provider-side publish/proof/settle journey requires a separate provider wallet and local encrypted backup; keep its private data off the app server. |
| U05 | Fund the explicitly named timeout/refund service, reload its pending job page, disconnect and reconnect Varial, then refund only after its 30-second contract deadline. | One funding hash, same job after reload/reconnect, one refund hash/ledger, full escrow returned to the original buyer, no proof settlement. For an ambiguous submission, retain and reconcile the original signed hash before any new financial intent. |
| U01 | On each visited write screen, exercise validation, cancel, pending, error, and success controls that correspond to the above cases. | Screen/route and observed result per control; mark controls not exercised as unverified. |

## Recording results

Add a public-only JSON report under `docs/evidence/ui/` with UTC observation time, network, wallet type, public address, service/job IDs, hashes, ledgers, chain status, official USDC balances, proof verification result, and exact limitations. Check each successful hash against Testnet RPC and public Horizon. Update only the acceptance rows whose entire scenario passed. A wallet prompt, a success toast, an isolated signer bridge, or a chain simulation is not a confirmed installed-wallet transaction.

The GitHub Actions owner billing lock is a separate release gate. Local tests and Vercel builds must continue to be reported as such until a hosted runner actually executes the workflow.

## Reconciled installed-wallet observations

The [job #51 purchase](evidence/ui/installed-varial-purchase-job-51-2026-12-17.json) has user-confirmed Varial approval, confirmed Testnet funding, provider proof settlement, and independent receipt verification. A later intended rejection check produced [settled job #52](evidence/ui/installed-varial-prompt-disappearance-job-52-2026-12-17.json) even though the user explicitly reports that the second prompt disappeared without their approval. The signature mechanism is unknown. It does not count as rejection evidence, and U02 stays NOT RUN. Stop further wallet transaction tests until investigated.

The wallet owner reports that the installed Varial extension has no way to look up job #52's funding hash in an Activity view. Do not request that check again. The confirmed public funding hash is `139c6fe567097e76bf56559759e65ae83eed41e2eb74c4ed0b9f8dda4a1a4693`; Horizon and RPC establish the transaction and ledger outcome, not which local signing path produced its signature or whether the owner approved a prompt. Do not export a recovery phrase, private key, signed envelope, or browser profile for attribution. A [local attribution audit](evidence/ui/job-52-signature-attribution-2026-12-18.json) confirmed that the same public address is also held by a local Testnet test identity, so on-chain source alone cannot settle attribution. Keep installed-wallet financial tests paused until a signing-path investigation yields evidence beyond this chain record.

On December 20, [future local buyer automation moved to a distinct Testnet address](evidence/automation-buyer-isolation-2026-12-20.json), with its own Friendbot XLM, official Circle trustline and 5 test USDC funded from the local provider test account. The old encrypted key remains locally because four earlier vaults have available funds; the normal identity helper refuses to load it for signing. This separation prevents routine new automation from using the installed-wallet address, but it does not resolve job #52 attribution or authorize another installed-wallet financial test.

The public [support lookup](https://blind-signal.vercel.app/support) now accepts the hash and reports source-labeled Testnet transaction status and Horizon ledger close time. If RPC cannot find an older transaction, a confirmed Horizon transaction can still be shown without implying wallet attribution. [Independent lookup evidence](evidence/ui/transaction-close-time-2026-12-18.json) records `SUCCESS`, ledger 6302182, and 2026-12-17 19:09:24 UTC. That time is the on-chain ledger close time, not a Varial Activity timestamp.
