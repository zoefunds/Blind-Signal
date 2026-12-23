"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Download,
} from "lucide-react";
import {
  Button,
  Details,
  ErrorBox,
  Field,
  PageTitle,
  Panel,
  Pill,
} from "./ui";
import { useWallet } from "./session";
import { useApi, api, download, explorer, type Envelope, type Service } from "@/lib/api";
import manifest from "../../../deployments/testnet.json";
const topics = [
  [
    "getting-started",
    "Get started",
    "Connect a wallet, establish the official asset trustline, and purchase your first query.",
  ],
  [
    "architecture",
    "Architecture",
    "Trace private input through local proof generation and atomic on-chain settlement.",
  ],
  [
    "api",
    "API reference",
    "Public read model, authoritative quotes, wallet sessions, and receipts.",
  ],
  [
    "provider",
    "Provider guide",
    "Publish a fixed scope, preserve snapshots, and generate proofs locally.",
  ],
  [
    "agents",
    "Agents & SDK",
    "Constrain delegated spending and use the same contract guarantees programmatically.",
  ],
  [
    "privacy",
    "Privacy & trust",
    "Understand precisely what is private, what is public, and what a proof does not establish.",
  ],
] as const;
export function Docs({ topic }: { topic?: string }) {
  return (
    <>
      <PageTitle
        eyebrow="Developer hub"
        title={
          topic
            ? (topics.find((t) => t[0] === topic)?.[1] ?? "Documentation")
            : "Build on verifiable answers"
        }
        description="Implementation guides, public interfaces, and the exact Testnet deployment. Inspect the source behind every claim."
        action={
          <a
            className="button secondary"
            href="https://github.com/zoefunds/Blind-Signal"
            target="_blank"
            rel="noreferrer"
          >
            View source <ArrowUpRight size={16} />
          </a>
        }
      />
      {!topic ? (
        <>
          <div className="grid three">
            {topics.map(([slug, title, desc]) => (
              <Link
                href={`/docs/${slug}`}
                className="panel service-card"
                key={slug}
              >
                <BookOpen size={22} color="var(--accent)" />
                <h2>{title}</h2>
                <p>{desc}</p>
                <span className="text-link">Read guide →</span>
              </Link>
            ))}
          </div>
          <Panel title="Deployment manifest" className="doc-body">
            <p>
              The immutable Testnet identifiers and cryptographic artifact
              hashes are shared across the application, SDK, and contracts.
            </p>
            <Button
              className="secondary"
              onClick={() => download("blindsignal-testnet.json", manifest)}
            >
              <Download size={16} />
              Download manifest
            </Button>
          </Panel>
        </>
      ) : (
        <div className="split">
          <article className="panel doc-body">
            <DocContent topic={topic} />
          </article>
          <Panel title="In this documentation">
            <nav className="stack">
              {topics.map(([slug, title]) => (
                <Link key={slug} className="text-link" href={`/docs/${slug}`}>
                  {title} →
                </Link>
              ))}
            </nav>
          </Panel>
        </div>
      )}
    </>
  );
}
function ApiSpecification() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  async function saveSpecification() {
    if (busy) return;
    setBusy(true); setError(null); setSaved(false);
    try {
      const document = await api<{ openapi?: unknown; info?: { title?: unknown }; paths?: unknown }>("/openapi.json");
      if (typeof document.openapi !== "string" || !document.openapi.startsWith("3.1.") ||
          document.info?.title !== "BlindSignal Testnet API" || !document.paths ||
          typeof document.paths !== "object" || Array.isArray(document.paths) ||
          Object.keys(document.paths).length === 0) {
        throw new Error("The API returned an invalid specification. Please try again.");
      }
      download("blindsignal-openapi.json", document);
      setSaved(true);
    } catch (cause) { setError(cause); }
    finally { setBusy(false); }
  }
  return <section aria-label="OpenAPI specification">
    <h2>Complete OpenAPI specification</h2>
    <p>Download the machine-readable API contract for your client or API explorer.
      It includes authentication, request validation, pagination and response schemas.
      Wallet sessions coordinate access; only Stellar contracts authorize settlement.</p>
    <p><a className="text-link" href="/api/openapi.json" target="_blank" rel="noreferrer">
      Open API specification <ArrowUpRight size={16} />
    </a></p>
    <Button className="secondary" busy={busy} onClick={() => void saveSpecification()}>
      <Download size={16} />{busy ? "Downloading specification…" : "Download OpenAPI JSON"}
    </Button>
    <p role="status" aria-live="polite">{saved ? "Specification downloaded. Import blindsignal-openapi.json into your API tool." : ""}</p>
    {error != null && <ErrorBox error={error} retry={() => void saveSpecification()} />}
    <p>Browser sessions use an HttpOnly cookie and a CSRF token for mutations.
      Local CLI clients use a bearer session. Never paste a wallet secret into an API tool.
      A successful quote or simulation does not transfer funds.</p>
  </section>;
}
function DocContent({ topic }: { topic: string }) {
  if (topic === "getting-started")
    return (
      <>
        <h2>Your first purchase</h2>
        <ol>
          <li>
            Connect Varial and select Stellar Testnet. Mainnet signing is
            blocked.
          </li>
          <li>
            Use <Link href="/onboarding">wallet setup</Link> to fund XLM, sign
            the official Circle USDC trustline, and obtain test USDC.
          </li>
          <li>
            Choose an inventory or revenue service and one of its fixed
            threshold tiers.
          </li>
          <li>
            Review price, fee, payout, snapshot, and expiry. Sign the exact
            escrow transaction, then use the separate Submit action to broadcast
            it. Keep the original transaction hash if confirmation is interrupted.
          </li>
          <li>
            Follow the job monitor. A valid YES or NO is billable. If no proof
            settles by expiry, request a full refund.
          </li>
          <li>
            Open the public receipt, export JSON, and independently reverify its
            proof.
          </li>
        </ol>
        <p>
          Test assets have no monetary value. Public answers can be reused by
          anyone.
        </p>
        <Link className="button" href="/onboarding">
          Set up wallet →
        </Link>
      </>
    );
  if (topic === "architecture")
    return (
      <>
        <h2>Authority stays on-chain</h2>
        <p>
          The provider registers a scope and snapshot commitment. A funded job
          captures its immutable price, snapshot, threshold, deadline, buyer,
          provider, asset, treasury, and verifier. Settlement checks exact
          public signals and the pinned Groth16 key before transferring USDC
          atomically.
        </p>
        <pre className="code">{`Provider-local records + secret salt\n    ↓ Poseidon commitment / Circom witness\nGroth16 proof + 8 public signals\n    ↓ provider-authorized settlement\nSoroban native BN254 verifier\n    ↓ atomic success only\nProvider payout + treasury fee`}</pre>
        <p>
          PostgreSQL is a replaceable public read model. It cannot authorize
          payment. The Next.js frontend and Fastify API use a shared runtime
          manifest and generated contract ABI.
        </p>
        <h2>Financial invariants</h2>
        <ul>
          <li>One terminal transition per job: settled or refunded.</li>
          <li>
            Only the registered provider can settle, and cannot redirect the
            payout.
          </li>
          <li>
            Refunds return the full escrow to the original wallet or vault.
          </li>
          <li>
            Agent gross allocation increases monotonically, including across
            refunds.
          </li>
          <li>No arbitrary admin drain or mutable verifier exists.</li>
        </ul>
      </>
    );
  if (topic === "privacy")
    return (
      <>
        <h2>What stays private</h2>
        <p>
          The sixteen committed source values, their exact sum, the high-entropy
          blinding salt, and the witness stay with the provider. The public API
          does not accept those inputs.
        </p>
        <h2>What is public</h2>
        <p>
          Addresses, scope, snapshot commitment, selected threshold, binary
          answer, timing, proof, escrow amounts, fees, and receipt are visible.
          Repeated threshold queries can reveal information. Fixed tiers limit,
          but do not eliminate, inference.
        </p>
        <h2>What a proof means</h2>
        <p>
          A proof validates computation against the committed snapshot. It does
          not establish the truth, completeness, origin, or real-world freshness
          of that data. All supplied demo records are synthetic and provider
          self-attested.
        </p>
        <h2>Current trust boundaries</h2>
        <p>
          This Testnet deployment uses a single-operator test ceremony and has
          not received an independent security audit. RPC responses, the token
          issuer’s controls, provider availability, browser security, and
          network resets remain operational dependencies. This is not a mainnet
          financial product.
        </p>
        <h2>Local backups</h2>
        <p>
          The browser snapshot manager uses PBKDF2-SHA256 with 600,000
          iterations and AES-GCM to encrypt your downloaded backup. Keep its
          passphrase separate. A compromised provider browser can still access
          material while it is decrypted.
        </p>
      </>
    );
  if (topic === "api")
    return (
      <>
        <h2>Public HTTP interfaces</h2>
        <p>
          Same-origin browser requests use <code>/api/v1</code>. Monetary writes
          are signed locally and submitted directly to Stellar RPC.
        </p>
        <ApiSpecification />
        <h2>Common endpoints</h2>
        <p>This table is a quick reference. The specification includes every API operation.</p>
        <div className="table-wrap" role="region" aria-label="Public API interfaces table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Path</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody>
              {[
                [
                  "GET",
                  "/services",
                  "Search, template, provider, price sort, pagination",
                ],
                ["GET", "/services/:id", "Fresh service and latest snapshot"],
                [
                  "POST",
                  "/quotes",
                  "Authoritative serviceId + threshold quote",
                ],
                ["GET", "/jobs/:id", "Authoritative immutable job state"],
                [
                  "GET",
                  "/jobs/:id/receipt",
                  "Terminal receipt and indexed transaction links",
                ],
                [
                  "GET",
                  "/jobs/:id/proof",
                  "Public proof bundle, never witness",
                ],
                [
                  "GET",
                  "/vaults/:id",
                  "Authoritative vault policy and accounting",
                ],
                ["GET", "/explorer/events", "Paginated confirmed events"],
                ["GET", "/providers/:address/earnings", "Confirmed provider gross, fee, net and refund counts by service and creation period"],
                ["GET", "/providers/:address/inbox", "Authenticated, paginated funded jobs and provider-reported proof stage"],
                ["POST", "/auth/challenge", "One-time SEP-53 wallet challenge"],
                [
                  "POST",
                  "/auth/verify",
                  "Bound signature verification and secure session",
                ],
              ].map(([m, p, d]) => (
                <tr key={p}>
                  <td>{m}</td>
                  <td>
                    <code>{p}</code>
                  </td>
                  <td>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <pre className="code">{`curl https://blind-signal.vercel.app/api/v1/services\n\ncurl -X POST https://blind-signal.vercel.app/api/v1/quotes \\\n  -H 'Content-Type: application/json' \\\n  -d '{"serviceId":"1","threshold":"500"}'`}</pre>
        <p>
          Atomic monetary amounts and u64 IDs are decimal strings. Wallet balance
          responses use decimal token amounts, as described in the schema. Bytes use{" "}
          <code>{'{"$bytes":"hex"}'}</code>. Indexed responses disclose
          deployment, ledger, freshness, and any history gap. Treat stale
          indexes as discovery data; signing always revalidates current state.
        </p>
      </>
    );
  if (topic === "provider")
    return (
      <>
        <h2>Publish without disclosing</h2>
        <ol>
          <li>Sign in and register the provider wallet.</li>
          <li>
            Create an inventory or revenue service with sixteen fixed slot
            labels and bounded threshold tiers.
          </li>
          <li>
            Import a synthetic JSON array of sixteen integer strings in the
            local snapshot manager.
          </li>
          <li>
            Download an encrypted backup. Preserve the salt and exact slot
            order.
          </li>
          <li>
            Sign the public snapshot commitment. Private values never enter that
            transaction.
          </li>
          <li>
            Use the local worker to load the original snapshot version, generate
            a fresh proof for the funded job context, and sign settlement.
          </li>
        </ol>
        <p>
          Never overwrite an old snapshot while funded jobs reference it. If
          material is lost, do not invent a proof; the job can refund after
          expiry.
        </p>
        <pre className="code">pnpm provider:run --watch</pre>
        <p>
          The local worker requires the pinned proving artifacts and dedicated
          Testnet identity. See the repository’s provider instructions for
          encrypted-key configuration.
        </p>
        <Link className="button" href="/provider">
          Open provider studio →
        </Link>
      </>
    );
  return (
    <>
      <h2>Policy first, autonomy second</h2>
      <p>
        A vault pins its owner, dedicated agent, service allowlist, per-query
        maximum, lifetime gross cap, and expiry. Only its owner can deposit,
        withdraw available funds, or revoke new purchases.
      </p>
      <p>
        The local agent saves its signed hash under a stable run ID before
        broadcast. Reusing that ID reconciles the same intent. An unresolved
        transaction never starts a replacement purchase.
      </p>
      <p>
        To run from the web app, start the listener on the device holding the
        dedicated agent identity. Sign in as the vault owner, open the vault,
        choose an objective and queue a run. The page shows the agent-reported
        steps, on-chain job links and a stop control. An already submitted
        transaction still needs reconciliation after a stop request.
      </p>
      <pre className="code">pnpm agent:listen --vault &lt;id&gt;</pre>
      <pre className="code">{`pnpm cli agent demo --vault <vault-id> \\
  --objective inventory --scope-tag <public-scope-hex> \\
  --threshold 500 --max-price-atomic 5000000 \\
  --service-ids 1 --run-id <stable-run-id> --yes
pnpm cli receipt verify --job <confirmed-job-id>`}</pre>
      <h2>Recovery</h2>
      <p>
        Revocation blocks new agent purchases, but existing jobs retain their
        terms. Expired jobs refund to the vault. The owner can withdraw
        available funds after revocation. Refunds never reset lifetime gross
        allocation.
      </p>
      <p>For a manual retry, use the same run ID and identical objective fields. The runner reconciles its saved hash before considering another action.</p>
      <Link className="button" href="/agents/new">
        Create a constrained vault →
      </Link>
    </>
  );
}
export function Support() {
  const [issue, setIssue] = useState("pending"),
    [hash, setHash] = useState(""),
    [lookup, setLookup] = useState<{ hash: string; status: string; ledger: number | null; closedAtUtc: string | null; statusSource: string; timeSource: string | null } | null>(null),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  return (
    <>
      <PageTitle
        eyebrow="Help & recovery"
        title="Keep your next step clear"
        description="Resolve wallet, funding, transaction, and proof issues without sharing private keys or records."
      />
      <div className="split">
        <Panel title="Find the right recovery path">
          <Field label="What do you need help with?">
            <select value={issue} onChange={(e) => {setIssue(e.target.value);setLookup(null);setError(null);}}>
              <option value="pending">A transaction is pending</option>
              <option value="wallet">Wallet or network connection</option>
              <option value="funding">Test token funding</option>
              <option value="proof">A provider hasn’t settled my query</option>
              <option value="snapshot">Missing private snapshot</option>
            </select>
          </Field>
          <div className="doc-body">
            <h2>
              {issue === "pending"
                ? "Reconcile before retrying"
                : issue === "wallet"
                  ? "Check the selected network"
                  : issue === "funding"
                    ? "XLM and USDC are different assets"
                    : issue === "proof"
                      ? "Check the job deadline"
                      : "Recover the exact snapshot version"}
            </h2>
            <p>
              {issue === "pending"
                ? "Do not repeat a money-moving action while its hash is unresolved. Check the submitted transaction below. An RPC timeout is not a failed transaction."
                : issue === "wallet"
                  ? "Select Stellar Testnet in Varial, unlock the extension, and reconnect. Account or network changes require a fresh review before signing."
                  : issue === "funding"
                    ? "Friendbot supplies XLM. Official Testnet USDC requires a trustline and Circle faucet funding. Faucet limits are external; refresh your actual balance after requesting."
                    : issue === "proof"
                      ? "The provider may be offline or missing its snapshot. Your escrow stays locked until a valid proof settles or the deadline passes. After expiry, request a full refund on the job page."
                      : "Restore your encrypted backup and its separate passphrase. Do not replace a snapshot with different values or salt. If the material is unavailable, allow the job to expire and refund."}
            </p>
          </div>
          {issue === "pending" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                setLookup(null);
                try {
                  const r = await api<{ hash: string; status: string; ledger: number | null; closedAtUtc: string | null; statusSource: string; timeSource: string | null }>(
                    `/v1/transactions/${hash}`,
                  );
                  setLookup(r);
                } catch (e) {
                  setError(e);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Field label="Transaction hash">
                <input
                  required
                  pattern="[0-9a-f]{64}"
                  value={hash}
                  onChange={(e) => {setHash(e.target.value.trim().toLowerCase());setLookup(null);setError(null);}}
                  placeholder="64-character transaction hash"
                />
              </Field>
              <Button type="submit" busy={busy} style={{ marginTop: 16 }}>
                Check actual transaction status
              </Button>
              {lookup?.hash === hash && (
                <div className="notice" role="status" style={{display:'block'}}>
                  <strong>Stellar Testnet {lookup.statusSource === "TESTNET_HORIZON_TRANSACTION" ? "Horizon" : "RPC"} status: {lookup.status}</strong>{lookup.ledger ? ` · ledger ${lookup.ledger.toLocaleString()}` : ""}.{" "}
                  {lookup.status === "SUCCESS"
                    ? "Confirmed on Stellar Testnet."
                    : lookup.status === "FAILED"
                      ? "Confirmed failure. Inspect the transaction and current contract state before starting a new action."
                      : lookup.statusSource === "TESTNET_RPC_AND_HORIZON"
                        ? "Neither Testnet RPC nor Horizon found this hash. This does not prove failure. Keep the original hash and check again before starting another money action."
                        : "This status does not prove failure. Keep the original hash and check again before starting another money action."}
                  {(lookup.status === "SUCCESS" || lookup.status === "FAILED") && <p>{lookup.closedAtUtc ? `Ledger closed ${lookup.closedAtUtc} (UTC, from Testnet Horizon).` : "The ledger close time is temporarily unavailable from Testnet Horizon."}</p>}
                  <p>This chain record cannot show whether Varial displayed the transaction or who approved a wallet prompt.</p>
                  {lookup.status !== "NOT_FOUND" && (
                    <> <a className="text-link" href={explorer(lookup.hash)} target="_blank" rel="noreferrer">Inspect transaction ↗</a></>
                  )}
                </div>
              )}
              {!!error && <ErrorBox error={error} />}
            </form>
          )}
          <Link
            className="text-link"
            href={
              issue === "funding" || issue === "wallet"
                ? "/onboarding"
                : issue === "snapshot"
                  ? "/docs/provider"
                  : "/jobs"
            }
          >
            Open recovery workspace →
          </Link>
        </Panel>
        <div className="stack">
          <Panel title="Report an issue">
            <p>
              Include the public transaction hash, deployment ID, steps to
              reproduce, and browser version. Never include seed phrases, salts,
              witness files, or private datasets.
            </p>
            <a
              className="button secondary"
              style={{ marginTop: 20 }}
              href="https://github.com/zoefunds/Blind-Signal/issues/new"
              target="_blank"
              rel="noreferrer"
            >
              Open GitHub issue <ArrowUpRight size={16} />
            </a>
            <Button
              className="ghost"
              onClick={() =>
                download("blindsignal-diagnostics.json", {
                  deploymentId: manifest.deploymentId,
                  network: "testnet",
                  browser: navigator.userAgent,
                  timestamp: new Date().toISOString(),
                })
              }
            >
              <Download size={16} />
              Download public diagnostics
            </Button>
          </Panel>
          <Panel title="Network & contracts">
            <Link className="text-link" href="/explorer">
              View indexed network activity →
            </Link>
            <a
              className="text-link"
              href={explorer(manifest.protocolId, "contract")}
              target="_blank"
              rel="noreferrer"
            >
              Inspect protocol contract ↗
            </a>
          </Panel>
        </div>
      </div>
    </>
  );
}
export function Demo() {
  const w = useWallet();
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoAttempt, setVideoAttempt] = useState(0);
  const steps = [
    [
      "01",
      "Prepare your wallet",
      "Connect a Testnet wallet, fund XLM, and obtain official test USDC.",
      "/onboarding",
      "Open wallet setup",
    ],
    [
      "02",
      "Buy an inventory answer",
      "Choose an approved threshold. Both YES and NO require real proof and both pay the provider.",
      "/marketplace/1",
      "Ask an inventory question",
    ],
    [
      "03",
      "Inspect the proof receipt",
      "Watch the query until actual confirmation. Export the receipt and independently verify the public proof.",
      "/jobs",
      "Open query monitor",
    ],
    [
      "04",
      "Exercise the refund path",
      "The timeout service intentionally has no automatic settlement. Fund a query, wait for the chain deadline, then refund.",
      "/marketplace/3",
      "Open timeout scenario",
    ],
    [
      "05",
      "Constrain an agent",
      "Create a vault with an allowlist and caps. The dedicated local agent must sign within that policy.",
      "/agents/new",
      "Configure an agent vault",
    ],
  ];
  return (
    <>
      <PageTitle
        eyebrow="Guided live Testnet demo"
        title="Follow the proof. Follow the payment."
        description="These actions use real Stellar Testnet contracts and official test USDC. Nothing on this page simulates a transaction."
      />
      <Panel title="Watch a verified Testnet journey">
        <div className="panel-heading" style={{ marginBottom: 16, flexWrap: "wrap" }}>
          <Pill tone="proof">2:56 · job #57</Pill>
          <Pill tone="success">Proof and payment confirmed</Pill>
        </div>
        <video
          key={videoAttempt}
          aria-label="BlindSignal job 57 Testnet purchase, proof, settlement, and receipt walkthrough"
          controls
          playsInline
          preload="metadata"
          onError={() => setVideoFailed(true)}
          onLoadedMetadata={() => setVideoFailed(false)}
          poster="/media/live-testnet-journey-2026-12-18-c-poster.png"
          style={{ display: "block", width: "100%", borderRadius: 16, background: "#10251d" }}
        >
          <source src="/media/live-testnet-journey-2026-12-18-c.webm" type="video/webm" />
          Your browser cannot play this WebM recording.
        </video>
        {videoFailed && (
          <div className="notice" role="alert" style={{ marginTop: 16 }}>
            The recording could not load. Check your connection and retry, or
            inspect the confirmed receipt and transaction evidence below.
            <Button
              className="secondary"
              style={{ marginTop: 12 }}
              onClick={() => { setVideoFailed(false); setVideoAttempt((attempt) => attempt + 1); }}
            >
              Retry recording
            </Button>
          </div>
        )}
        <p style={{ margin: "16px 0" }}>
          A dedicated local Testnet SDK signer funded 0.50 official test USDC.
          The provider generated a real proof and the contract released 0.49
          to the provider and 0.01 to treasury. The continuous recording was
          uniformly sped up by 1.16× to fit three minutes. Historical rejection,
          refund, and agent scenes are labeled; this video does not show an
          installed wallet approval.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <Link className="button secondary" href="/receipts/57">
            Verify job #57 receipt <ArrowUpRight size={15} />
          </Link>
          <a
            className="button secondary"
            href="/media/live-testnet-demo-2026-12-18-c.json"
            target="_blank"
            rel="noreferrer"
          >
            Inspect transaction evidence <ArrowUpRight size={15} />
          </a>
        </div>
      </Panel>
      <DemoReadiness walletReady={!!w.address && w.network === manifest.networkPassphrase} />
      <div className="stack">
        {steps.map(([n, title, desc, href, label]) => (
          <Panel key={n}>
            <div className="panel-heading">
              <Pill tone="proof">STEP {n}</Pill>
              {n === "01" && w.address && (
                <Pill tone="success">Wallet connected</Pill>
              )}
            </div>
            <h2>{title}</h2>
            <p style={{ margin: "14px 0 20px" }}>{desc}</p>
            <Link className="button secondary" href={href}>
              {label} <ArrowUpRight size={15} />
            </Link>
          </Panel>
        ))}
      </div>
      <Panel title="Inspect the failure boundaries">
        <p>These recorded Testnet checks are safe to inspect without signing. Both rejections happened during RPC simulation; neither was a failed ledger transaction or a charge.</p>
        <div className="stack" style={{marginTop:16}}>
          <div>
            <h3>Tampered proof</h3>
            <p>The protocol rejected an altered public signal with contract error #12. The funded job and balances stayed unchanged before a valid proof settled it.</p>
            <a className="text-link" href="https://github.com/zoefunds/Blind-Signal/blob/main/docs/evidence/smoke-b6e6d34d22.json#L23-L33" target="_blank" rel="noreferrer">Inspect actual simulation evidence ↗</a>
          </div>
          <div>
            <h3>Disallowed agent service</h3>
            <p>The vault policy rejected an agent quote outside its service allowlist with contract error #16. The same smoke run checked balances before and after.</p>
            <a className="text-link" href="https://github.com/zoefunds/Blind-Signal/blob/main/docs/evidence/smoke-b6e6d34d22.json#L312-L322" target="_blank" rel="noreferrer">Inspect policy-denial evidence ↗</a>
          </div>
        </div>
      </Panel>
    </>
  );
}
function DemoReadiness({ walletReady }: { walletReady: boolean }) {
  const network = useApi<{ ready: boolean; network: string; indexLagLedgers: number; coverageGap: boolean; indexStale: boolean }>("/readyz", 15000);
  const service = useApi<Envelope<Service>>(`/v1/services/${manifest.publicDemoServiceIds[0]}`, 15000);
  const provider = useApi<{ online: boolean; lastSeen: string | null; source: string }>(service.data ? `/v1/providers/${service.data.data.provider}/presence` : null, 15000);
  const snapshot = service.data?.data.snapshot;
  const fresh = !!snapshot && BigInt(snapshot.data.observed_at) + BigInt(service.data!.data.terms.max_age) >= BigInt(Math.floor(Date.now() / 1000));
  const providerPathAvailable = network.data?.ready === true && service.data?.data.active === true && fresh && provider.data?.online === true;
  return (
    <Panel title="Live demo readiness">
      <p style={{ marginBottom: 16 }}>These are current public checks. Provider presence is self-reported and never guarantees proof or payment; the contract checks a fresh quote when a query is funded.</p>
      {network.isPending || service.isPending || (service.data && provider.isPending) ? <p className="notice">Checking Testnet, inventory snapshot, and provider heartbeat…</p> : null}
      {network.error && <ErrorBox error={network.error} retry={() => void network.refetch()} />}
      {service.error && <ErrorBox error={service.error} retry={() => void service.refetch()} />}
      {provider.error && <ErrorBox error={provider.error} retry={() => void provider.refetch()} />}
      <Details rows={[
        ["Testnet API and index", network.data ? network.data.ready ? `Ready · ${network.data.indexLagLedgers} ledger lag` : "Degraded · do not sign until recovered" : "Checking or unavailable"],
        ["Inventory snapshot", service.data ? !service.data.data.active ? "Service inactive" : fresh ? `v${service.data.data.latest} within registered max age` : "Snapshot stale or unavailable" : "Checking or unavailable"],
        ["Demo provider", provider.data ? provider.data.online ? "Heartbeat reported within 90 seconds" : "No recent heartbeat · settlement may be delayed" : "Checking or unavailable"],
        ["Your wallet", walletReady ? "Connected on Stellar Testnet" : "Connect and verify Stellar Testnet before funding"],
      ]} />
      <Pill tone={providerPathAvailable ? "success" : "warning"}>{providerPathAvailable ? "Provider path currently available" : "Check readiness before funding"}</Pill>
      <p style={{ marginTop: 14, fontSize: 12 }}>If a funded query is not settled, its escrow remains refundable after the on-chain deadline. The timeout scenario intentionally has no automatic proof.</p>
      {(network.error || service.error || provider.error || network.data?.ready === false || service.data?.data.active === false || (service.data && !fresh) || provider.data?.online === false) &&
        <div className="notice" style={{marginTop:16}}>
          <strong>Live path unavailable or degraded.</strong> Inspect dated public Testnet evidence while it recovers: <a className="text-link" href="https://github.com/zoefunds/Blind-Signal/blob/main/docs/evidence/provider-privacy-job-54-2026-12-18.json" target="_blank" rel="noreferrer">verified proof settlement #54, recorded 18 December 2026 ↗</a> and <a className="text-link" href="https://github.com/zoefunds/Blind-Signal/blob/main/docs/evidence/ui/provider-inbox-live-2026-12-18.json" target="_blank" rel="noreferrer">full escrow refund #55, recorded 18 December 2026 ↗</a>. These historical results do not assert that the network is currently ready.
        </div>}
    </Panel>
  );
}
