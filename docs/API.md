# Public API reference

Production: [blind-signal-api.vercel.app](https://blind-signal-api.vercel.app/readyz). The browser uses its same-origin frontend proxy. All `/v1` responses and mutations are Testnet scoped to the [deployment manifest](../deployments/testnet.json). This is a reference to implemented routes in [app.ts](../apps/api/src/app.ts), [auth.ts](../apps/api/src/auth.ts) and [preferences.ts](../apps/api/src/preferences.ts); contract writes are signed by the user's wallet or a constrained local agent, not by this API.

This handwritten reference is not an OpenAPI schema. No machine-readable OpenAPI endpoint or document is currently shipped; generating and validating complete request/response schemas remains an open BUILD requirement.

| Route | Method | Purpose |
| --- | --- | --- |
| `/healthz`, `/readyz` | GET | Process liveness; database, chain and index readiness |
| `/v1/config` | GET | Network, asset and deployment IDs |
| `/v1/wallets/:address/status` | GET | Horizon account, official USDC trustline and balance |
| `/v1/funding/usdc` | GET | Official Testnet faucet instructions |
| `/v1/funding/xlm` | POST | Friendbot XLM for a new public account; no USDC |
| `/v1/services`, `/v1/jobs`, `/v1/vaults`, `/v1/providers` | GET | Paginated indexed public lists with supported filters. Provider rows include decimal-string `serviceCount` and `activeServiceCount` across that provider's services in the current deployment, independent of page size. Active count describes the service flag, not snapshot freshness or provider availability. |
| `/v1/services/:id`, `/v1/services/:id/snapshots` | GET | Authoritative service detail; indexed snapshot history. History accepts `limit` (1–100, default 24) and optional positive decimal-string `beforeVersion`; `nextBeforeVersion` is the exclusive cursor for older versions, or null. New snapshots do not shift subsequent older pages. |
| `/v1/quotes` | POST | Authoritative current quote for `serviceId`, `threshold` |
| `/v1/jobs/:id`, `/v1/vaults/:id`, `/v1/providers/:address` | GET | Authoritative RPC detail |
| `/v1/providers/:address/stats` | GET | Full indexed provider service/job counts, confirmed payout totals and seven latest creation-day aggregates |
| `/v1/provider-metadata` | POST | Authenticated immutable public profile document: `title` (3–100 characters), `description` (1–2000). Address is bound to the session. Returns canonical JSON and its hash; publication separately requires provider-authorized `register_provider` or `update_provider`. |
| `/v1/jobs/:id/receipt`, `/v1/jobs/:id/proof` | GET | Terminal receipt and indexed public proof, when available |
| `/v1/jobs/:id/events` | GET | Job event stream |
| `/v1/explorer/events`, `/v1/explorer/stats` | GET | Indexed public chain activity and statistics |
| `/v1/transactions/:hash`, `/v1/transactions/observe` | GET, POST | RPC transaction state; observe a confirmed protocol invocation for indexing |
| `/v1/metadata`, `/v1/metadata/:hash` | POST, GET | Authenticated public metadata publish; content-addressed read |
| `/v1/provider/heartbeat`, `/v1/providers/:address/presence` | POST, GET | Provider-reported presence, not proof progress |
| `/v1/providers/:address/inbox` | GET | Session-owner-only funded jobs |
| `/v1/jobs/:id/telemetry` | GET | Provider-reported stage and freshness, not settlement evidence |
| `/v1/auth/challenge`, `/v1/auth/verify`, `/v1/auth/session`, `/v1/auth/logout` | POST, POST, GET, POST | Wallet-signed session lifecycle |
| `/v1/me`, `/v1/me/notifications`, `/v1/me/notifications/read` | GET/PATCH, GET, POST | Session preferences and chain-derived notifications |

`POST /v1/quotes` accepts strict JSON `{"serviceId":"1","threshold":"500"}`. Identifiers and money fields are decimal integer strings. List endpoints accept bounded `limit` and numeric `cursor`; filters depend on list kind and include address/status/template/search where applicable. Use the response `nextCursor` rather than guessing a page boundary. Indexed responses carry `deploymentId` and a source/cursor envelope; a successful read is not transaction confirmation.

`GET /v1/services` also accepts `freshness=fresh|stale` and `maxPriceAtomic=<nonnegative integer>` for server-side filtering before pagination. Freshness compares the indexed latest snapshot's provider-declared observation time plus the service's on-chain `max_age` with the API server's current time; it does not establish provider availability or real-world data provenance. `provider` filters by exact public Stellar address. The marketplace accepts a human decimal Testnet USDC maximum and converts it to seven-decimal atomic units before calling the API. A `nextCursor` appears only when another matching row exists.

`GET /v1/jobs` accepts `buyer`, `provider`, or `agent` as exact public Stellar addresses, `status=1|2|3`, and `funding=Direct|Vault`. The `agent` filter reads the immutable vault-funded job terms, so it finds agent-signed purchases even when the job has no top-level agent field. Filtering runs before pagination. Jobs, services, and vaults sort by numeric on-chain ID newest first; provider listings sort by their numeric creation timestamp. The displayed job price is the immutable amount funded, including after settlement or refund; it is not a current escrow balance.

`GET /v1/providers/:address/stats` aggregates all indexed objects for the exact public provider address without the list endpoint's 100-row page cap. It returns `active_services`, `pending_jobs`, `settled_jobs`, `gross_settled_atomic`, `net_earned_atomic` and `payoutDays` as decimal strings and UTC dates. The chart groups settled job payouts by the job's creation day, not settlement day; it displays the latest seven days with settlements. The enclosing envelope reports index ledger, staleness and coverage. The amounts describe confirmed indexed contract state, not a Horizon wallet balance; refresh or verify the receipt when index coverage is degraded.

`GET /v1/explorer/events` accepts `kind` and `search` before pagination. A decimal `search` is an exact object ID, a 64-character hexadecimal value is an exact transaction hash, and a complete Stellar address is matched against public event/object participants (buyer, provider, vault owner or agent). Other text is a case-insensitive literal fragment across those public fields. The result may contain several events from one transaction. The response includes `nextCursor` only when another matching event exists; `cursor` is an offset within the filtered result, not the unfiltered event stream.

Wallet login requests a short-lived challenge bound to the Testnet passphrase, deployment ID, API origin, address and nonce. `/v1/auth/verify` checks the Stellar signed message and consumes the challenge once. Browser sessions use an HttpOnly, Secure, SameSite Strict cookie and a CSRF token on mutations; CLI sessions return a bearer token. Session tokens and CSRF tokens are stored as hashes in PostgreSQL. Do not log or put the returned tokens in a URL.

Use `GET /v1/transactions/:hash` and the on-chain job after a wallet submission. The lookup reports status, ledger, and, for confirmed `SUCCESS` or `FAILED`, `closedAtUtc` from the Testnet Horizon ledger with `timeSource: TESTNET_HORIZON_LEDGER`. `statusSource: TESTNET_RPC` means RPC confirmed the transaction. If RPC reports `NOT_FOUND` or is unavailable, a confirmed Horizon transaction can supply status with `statusSource: TESTNET_HORIZON_TRANSACTION`; this read-only fallback never authorizes a new purchase. If both sources report absence, the response remains `NOT_FOUND` with `statusSource: TESTNET_RPC_AND_HORIZON`. If RPC is unavailable and Horizon finds no transaction, the API returns 503 rather than claiming absence. If Horizon cannot supply a confirmed ledger's time, `closedAtUtc` is null. The result does not identify a wallet UI or signer device. `NOT_FOUND` or an RPC timeout can be ambiguous; retain the original hash and reconcile before any new money action. The provider telemetry route can be absent or stale while a job is funded. A settled receipt must correspond to a terminal on-chain job and confirmed transaction; [protocol rules](PROTOCOL.md) and [operations](OPERATIONS.md) describe the boundary.

The SDK's `verifyReceipt(jobId)` checks the deployment and authoritative job state, returning `publicBundleVerified: null` when no bundle was supplied. Fetch `GET /v1/jobs/:id/proof` and pass its `data.bundle` as the second argument to check the pinned verification key, all eight immutable job signal bindings, proof digest and a read-only simulation of the deployed native verifier. The browser receipt uses this same SDK path. `pnpm sdk:receipt-live` runs positive and altered-bundle checks against historical public Testnet receipts; it submits no transaction.
