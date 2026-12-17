"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Clock,
  Download,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import {
  useApi,
  api,
  ApiError,
  type Envelope,
  type Job,
  money,
  time,
  short,
  explorer,
  download,
} from "@/lib/api";
import {
  Button,
  CopyButton,
  Details,
  Empty,
  ErrorBox,
  IndexStatus,
  PageTitle,
  Panel,
  Pill,
  Skeleton,
} from "./ui";
import { TransactionAction, useWallet } from "./session";
import {ProviderLocalProof} from './provider-proof';
import manifest from "../../../deployments/testnet.json";
export function JobStatus({ status }: { status: number }) {
  return (
    <Pill
      tone={status === 2 ? "success" : status === 3 ? "neutral" : "warning"}
    >
      {status === 2
        ? "Settled"
        : status === 3
          ? "Refunded"
          : "Funded · awaiting proof"}
    </Pill>
  );
}
export function JobsTable({ jobs }: { jobs: Job[] }) {
  return (
    <>
    <div className="table-wrap jobs-desktop-table" role="region" aria-label="Queries table" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Query</th>
            <th>Template / threshold</th>
            <th>Status</th>
            <th>Funding</th>
            <th>Price</th>
            <th>Created</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.terms.id}>
              <td>
                <Link href={`/jobs/${j.terms.id}`}>Query #{j.terms.id} ↗</Link>
              </td>
              <td>
                {j.terms.template_id === 1 ? "Inventory" : "Revenue"} ≥{" "}
                {j.terms.threshold}
              </td>
              <td>
                <JobStatus status={j.status} />
              </td>
              <td>{j.terms.funding.tag === "Vault" ? "Agent vault" : "Direct wallet"}</td>
              <td>{money(j.terms.price)} USDC</td>
              <td>{time(j.terms.created_at)}</td>
              <td>{j.status === 2 ? (j.answer ? "YES" : "NO") : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="jobs-mobile-cards">
      {jobs.map((j) => (
        <Link className="panel job-card" href={`/jobs/${j.terms.id}`} key={j.terms.id}>
          <div className="job-card-head"><span className="mono">Query #{j.terms.id}</span><JobStatus status={j.status} /></div>
          <strong>{j.terms.template_id === 1 ? "Inventory" : "Revenue"} ≥ {j.terms.threshold}</strong>
          <div className="job-card-details">
            <span>Funding</span><span>{j.terms.funding.tag === "Vault" ? "Agent vault" : "Direct wallet"}</span>
            <span>Price</span><span>{money(j.terms.price)} test USDC</span>
            <span>Result</span><span>{j.status === 2 ? (j.answer ? "YES" : "NO") : j.status === 3 ? "Refunded" : "Awaiting proof"}</span>
            <span>Created</span><span>{time(j.terms.created_at)}</span>
          </div>
          <span className="text-link">Open query ↗</span>
        </Link>
      ))}
    </div>
    </>
  );
}
export function Jobs({ provider = false }: { provider?: boolean }) {
  const w = useWallet(),
    [view, setView] = useState("all"),
    [status, setStatus] = useState(""),
    [funding, setFunding] = useState(""),
    [cursor, setCursor] = useState(0);
  const params = new URLSearchParams({limit:"24",cursor:String(cursor),...(status?{status}:{}),...(funding?{funding}:{})});
  if (provider && w.address) params.set("provider",w.address);
  else if (view === "mine" && w.address) params.set("buyer",w.address);
  else if (view === "agent" && w.address) params.set("agent",w.address);
  else if (view === "provider" && w.address) params.set("provider",w.address);
  const disconnectedView = !provider && view !== "all" && !w.address;
  const q = useApi<Envelope<Job[]>>(
    disconnectedView ? null : `/v1/jobs?${params}`,
    10000,
  );
  return (
    <>
      <PageTitle
        eyebrow={provider ? "Provider workspace" : "Your intelligence ledger"}
        title={provider ? "Proof inbox" : "Queries"}
        description={
          provider
            ? "Review funded jobs against their immutable snapshot. Settlement requires your local private material and a valid proof."
            : "Track every funded question, confirmed result, and refund. Your receipt is independently checkable."
        }
        action={
          <Link className="button" href="/marketplace">
            New query <ArrowUpRight size={16} />
          </Link>
        }
      />
      <div className="toolbar">
        {!provider && (
          <div className="tabs jobs-view-tabs">
            <button
              className={view === "all" ? "active" : ""}
              onClick={() => {
                setView("all");
                setCursor(0);
              }}
            >
              All public queries
            </button>
            <button
              disabled={!w.address}
              className={view === "mine" ? "active" : ""}
              onClick={() => {
                setView("mine");
                setCursor(0);
              }}
            >
              My purchases{!w.address ? " · connect wallet" : ""}
            </button>
            <button disabled={!w.address} className={view === "agent" ? "active" : ""} onClick={() => {setView("agent");setCursor(0);}}>
              Agent-signed
            </button>
            <button disabled={!w.address} className={view === "provider" ? "active" : ""} onClick={() => {setView("provider");setCursor(0);}}>
              Provider jobs
            </button>
          </div>
        )}
        <select
          aria-label="Query status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setCursor(0);
          }}
        >
          <option value="">All statuses</option>
          <option value="1">Awaiting proof</option>
          <option value="2">Settled</option>
          <option value="3">Refunded</option>
        </select>
        <select aria-label="Funding source" value={funding} onChange={(event) => {setFunding(event.target.value);setCursor(0);}}>
          <option value="">All funding</option>
          <option value="Direct">Direct wallet</option>
          <option value="Vault">Agent vault</option>
        </select>
      </div>
      {disconnectedView ? (
        <Empty title="Connect a Testnet wallet to use this view" href="/onboarding" label="Connect wallet">
          Wallet-specific buyer, agent, and provider filters need a connected public address.
        </Empty>
      ) : q.isPending ? (
        <Skeleton />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : q.data?.data.length ? (
        <JobsTable jobs={q.data.data} />
      ) : (
        <Empty
          title={provider ? "No provider queries" : view === "mine" ? "No purchases from this wallet" : view === "agent" ? "No agent-signed queries" : view === "provider" ? "No jobs for this provider" : "No queries in this view"}
          href="/marketplace"
          label="Explore services"
        >
          {provider ? "Funded jobs for this provider appear here with their immutable terms." : view === "agent" ? "Queries signed by this agent appear here after their vault policy permits a purchase." : "Fund a query to start building your verifiable intelligence history."}
        </Empty>
      )}
      <IndexStatus data={q.data} />
      <div className="form-actions">
        {cursor > 0 && (
          <Button
            className="secondary"
            onClick={() => setCursor(Math.max(0, cursor - 24))}
          >
            Previous
          </Button>
        )}
        {q.data?.nextCursor != null && (
          <Button
            className="secondary"
            onClick={() => setCursor(q.data!.nextCursor!)}
          >
            Next
          </Button>
        )}
      </div>
    </>
  );
}
export function JobDetail({
  id,
  receipt = false,
  initialJob,
}: {
  id: string;
  receipt?: boolean;
  initialJob?: Envelope<Job> | null;
}) {
  const wallet=useWallet();
  const q = useApi<Envelope<Job>>(`/v1/jobs/${id}`, 5000, initialJob ?? undefined),
    telemetry = useApi<{
      source: "PROVIDER_REPORTED";
      stage: string | null;
      txHash: string | null;
      updatedAt: string | null;
      fresh: boolean;
    }>(q.data?.data.status === 1 && q.data.data.terms.service_id !== manifest.demoTimeoutServiceId ? `/v1/jobs/${id}/telemetry` : null, 5000),
    providerPresence = useApi<{
      source: "PROVIDER_REPORTED";
      online: boolean;
      lastSeen: string | null;
    }>(q.data?.data.status === 1 && q.data.data.terms.service_id !== manifest.demoTimeoutServiceId ? `/v1/providers/${q.data.data.terms.provider}/presence` : null, 15000),
    receiptQuery = useApi<
      Envelope<{
        transactions: {
          tx_hash: string;
          ledger: number;
          data: { data: { kind: string } };
        }[];
      }>
    >(
      q.data && q.data.data.status !== 1 ? `/v1/jobs/${id}/receipt` : null,
      15000,
    );
  const [ledgerTime, setLedgerTime] = useState(0),
    [verify, setVerify] = useState<string[]>([]),
    [verifying, setVerifying] = useState(false),
    [proofStatus, setProofStatus] = useState(""),
    [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let active = true;
    async function update() {
      try {
        const { BlindSignalClient } =
          await import("../../../packages/sdk/src/index");
        const l = await new BlindSignalClient(manifest).ledger();
        if (active) setLedgerTime(Number(l.timestamp));
      } catch {}
    }
    void update();
    const timer = setInterval(() => void update(), 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  async function verifyProof() {
    setVerifying(true);
    setError(null);
    setVerify([]);
    setProofStatus("Fetching the public proof bundle…");
    try {
      const { BlindSignalClient } =
        await import("../../../packages/sdk/src/index");
      const c = new BlindSignalClient(manifest);
      let b: Envelope<{
        bundle: { proofHex: string; signalsHex: string[]; vkHash: string };
      }> | null = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          b = await api<Envelope<{
            bundle: { proofHex: string; signalsHex: string[]; vkHash: string };
          }>>(`/v1/jobs/${id}/proof`);
          break;
        } catch (e) {
          if (!(e instanceof ApiError) || e.code !== "PROOF_BUNDLE_UNAVAILABLE") throw e;
          if (attempt === 5) throw new Error("The settlement is confirmed, but its public proof has not been indexed yet. Try verification again shortly.");
          setProofStatus("Settlement confirmed on-chain. Waiting for the public proof to be indexed…");
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      }
      if (!b) throw new Error("Public proof unavailable");
      setProofStatus("Checking the proof against the deployed verifier…");
      const result = await c.verifyReceipt(BigInt(id), b.data.bundle);
      if (!result.publicBundleVerified) throw new Error("Public proof verification failed");
      setVerify([
        "Deployment and immutable verification key match",
        "Public proof signals match the immutable job",
        "Public proof digest matches the on-chain job",
        "Native BN254 verifier accepted the public proof (read-only RPC simulation)",
        "Confirmed job state records atomic settlement",
      ]);
    } catch (e) {
      const messages: Record<string, string> = {
        JOB_NOT_SETTLED: "This job has no confirmed proof settlement.",
        PROOF_VK_MISMATCH: "The public bundle uses a different verification key.",
        PROOF_BUNDLE_FORMAT: "The public proof bundle has invalid bytes.",
        PROOF_SIGNAL_COUNT: "The public proof bundle has the wrong number of signals.",
        PROOF_SIGNAL_NONCANONICAL: "The public proof bundle contains a noncanonical signal.",
        PROOF_SIGNALS_JOB_MISMATCH: "Public proof signals do not match this immutable job.",
        PROOF_DIGEST_MISMATCH: "Public proof bytes do not match the on-chain receipt.",
        PROOF_VERIFIER_MISMATCH: "This job points to a different verifier contract.",
        PROOF_VERIFIER_REJECTED: "The deployed native verifier rejected this public proof.",
      };
      setError(e instanceof Error && messages[e.message] ? new Error(messages[e.message]) : e);
    } finally {
      setVerifying(false);
      setProofStatus("");
    }
  }
  if (q.isPending) return <Skeleton />;
  if (q.error || !q.data)
    return <ErrorBox error={q.error} retry={() => void q.refetch()} />;
  const j = q.data.data,
    expired = ledgerTime >= Number(j.terms.expires_at),
    demoTimeout = j.terms.service_id === manifest.demoTimeoutServiceId;
  const report = telemetry.data;
  const reportedStage = report?.stage
    ? ({
        PROVING_LOCAL: "Proving locally",
        PROOF_VERIFIED_LOCAL: "Proof checked locally",
        SETTLEMENT_SUBMITTED: "Settlement transaction submitted",
        SETTLEMENT_UNRESOLVED: "Settlement status unresolved",
        SETTLEMENT_CONFIRMED: "Settlement reported; checking chain",
        SETTLEMENT_FAILED: "Settlement transaction failed",
        PROVIDER_ERROR: "Processing issue",
      } as Record<string, string>)[report.stage] ?? "Provider update received"
    : null;
  const provingReported = !!report?.fresh && (report.stage === "PROVING_LOCAL" || report.stage === "PROOF_VERIFIED_LOCAL");
  const providerIssueReported = !!report?.fresh && (report.stage === "PROVIDER_ERROR" || report.stage === "SETTLEMENT_FAILED");
  const settlementUnresolvedReported = !!report?.fresh && report.stage === "SETTLEMENT_UNRESOLVED";
  return (
    <>
      <Link className="text-link" href="/jobs">
        ← All queries
      </Link>
      <PageTitle
        eyebrow={receipt ? "Public proof receipt" : "On-chain query monitor"}
        title={`${receipt ? "Receipt" : "Query"} #${id}`}
        description={`${j.terms.template_id === 1 ? "An inventory" : "A revenue"} threshold of ${j.terms.threshold}, bound to snapshot v${j.terms.snapshot.data.version}.`}
        action={<JobStatus status={j.status} />}
      />
      <div className="split">
        <div className="stack">
          {j.status === 1 && wallet.address === j.terms.provider && !expired && <ProviderLocalProof id={id} onSettled={()=>void q.refetch()}/>}
          {j.status === 2 && (
            <Panel>
              <Pill tone="success">
                <ShieldCheck size={12} />
                PROOF VERIFIED · SETTLEMENT CONFIRMED
              </Pill>
              <div className={`answer ${!j.answer ? "no" : ""}`}>
                {j.answer ? "YES" : "NO"}
              </div>
              <p>
                Based on the registered snapshot, the total{" "}
                {j.answer ? "meets" : "does not meet"} the selected threshold.
                The underlying records remain private.
              </p>
              {!receipt && (
                <Link
                  className="button secondary"
                  style={{ marginTop: 20 }}
                  href={`/receipts/${id}`}
                >
                  Open public receipt <ArrowUpRight size={15} />
                </Link>
              )}
            </Panel>
          )}
          <Panel title="Proof-to-payment lifecycle">
            <div className="timeline">
              {[
                [
                  "Escrow funded",
                  "The job and its immutable terms are recorded on-chain.",
                  true,
                ],
                [
                  demoTimeout && j.status !== 2 ? "Demo timeout" : j.status === 2 ? "Provider proof accepted" : j.status === 3 ? "Proof window ended" : providerIssueReported ? "Provider issue reported" : settlementUnresolvedReported ? "Settlement outcome unresolved" : provingReported ? "Provider proving" : "Awaiting provider proof",
                  j.status === 2
                    ? "A valid provider proof was submitted and accepted on-chain."
                    : j.status === 3 && !demoTimeout
                      ? "No proof settled before the deadline. The escrow was returned."
                    : demoTimeout
                      ? "This explicit demo service does not run a provider proof. Its funded escrow remains recoverable after the deadline."
                    : providerIssueReported
                      ? expired
                        ? "The provider reported a failed attempt. No proof settled before the on-chain deadline; full escrow can now be refunded."
                        : "The provider reported a failed attempt. This job remains funded; a valid proof may still settle before the deadline. Otherwise, full escrow can be refunded."
                    : settlementUnresolvedReported
                      ? "The provider reports a submitted settlement transaction without a confirmed outcome. Inspect its hash; the on-chain job state remains authoritative."
                    : provingReported
                      ? "The provider reports private computation on its device. This is not a payment guarantee."
                      : "Private computation may run on the provider’s device. No progress is inferred until a provider report arrives.",
                  j.status !== 1,
                ],
                [
                  j.status === 3 ? "Refund confirmed" : demoTimeout ? "Refund availability" : "Verification & settlement",
                  j.status === 2
                    ? "Native proof verification and USDC transfers confirmed atomically."
                    : j.status === 3
                      ? "Deadline passed. Full escrow returned."
                      : demoTimeout
                        ? "No proof is expected in this demo scenario. Full escrow can be refunded when the contract deadline passes."
                      : "Waiting for a valid provider-submitted proof.",
                  j.status !== 1,
                ],
                [
                  "Receipt ready",
                  j.status !== 1
                    ? "Public terminal state is available for inspection."
                    : "Available after confirmed settlement or refund.",
                  j.status !== 1,
                ],
              ].map(([title, desc, complete], i) => (
                <div
                  className={`timeline-item ${complete ? "complete" : ""}`}
                  key={String(title)}
                >
                  <span className="timeline-icon">
                    {complete ? <Check size={14} /> : <Clock size={14} />}
                  </span>
                  <h3>{title}</h3>
                  <p>{desc}</p>
                  {i === 1 && j.status === 2 && (
                    <Pill tone="success">Proof confirmed on-chain</Pill>
                  )}
                  {i === 1 && j.status === 3 && (
                    <Pill>{demoTimeout ? "Demo timeout completed · full refund" : "No proof settled before refund"}</Pill>
                  )}
                  {i === 1 && j.status === 1 && demoTimeout && (
                    <Pill tone="warning">No provider proof is scheduled · refund after expiry</Pill>
                  )}
                  {i === 1 && j.status === 1 && !demoTimeout && (
                    <div className="stack job-provider-status" role="status" aria-live="polite">
                      <Pill tone={providerIssueReported || settlementUnresolvedReported ? "warning" : "neutral"}>
                        {telemetry.isPending
                          ? "Checking provider report…"
                          : telemetry.error
                            ? "Provider report temporarily unavailable"
                            : reportedStage
                              ? `${report?.fresh ? "Provider reports" : "Last provider report"}: ${reportedStage}`
                              : "Waiting for a provider progress report"}
                      </Pill>
                      <Pill tone={providerPresence.data && !providerPresence.data.online ? "warning" : "neutral"}>
                        {providerPresence.isPending
                          ? "Checking provider heartbeat…"
                          : providerPresence.error
                            ? "Provider heartbeat unavailable"
                            : providerPresence.data?.online
                              ? "Provider-reported heartbeat recent · proof still required"
                              : "No recent provider heartbeat · settlement unconfirmed"}
                      </Pill>
                      {providerPresence.data && !providerPresence.data.online && (
                        <small>The provider may be offline. The full escrow remains refundable after the on-chain deadline.</small>
                      )}
                      {providerIssueReported && (
                        <small>Provider telemetry reports a failed attempt, not a terminal ledger result. Keep this query open for a valid proof or refund after the on-chain deadline.</small>
                      )}
                      {settlementUnresolvedReported && (
                        <small>The provider-reported transaction has no confirmed result here. Inspect its hash and this job’s on-chain status before taking another action.</small>
                      )}
                      {ledgerTime > 0 && !expired && (
                        <small>Refund eligibility in {Math.max(0, Number(j.terms.expires_at) - ledgerTime)} seconds, based on the last confirmed ledger.</small>
                      )}
                      {report?.updatedAt && (
                        <small>
                          Provider-reported at {new Date(report.updatedAt).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}
                          {!report.fresh && " · report may be stale"}
                        </small>
                      )}
                      {report?.txHash && report.stage?.startsWith("SETTLEMENT_") && (
                        <a className="text-link" href={explorer(report.txHash)} target="_blank" rel="noreferrer">
                          Inspect reported transaction {short(report.txHash)} ↗
                        </a>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Cryptographic binding">
            <Details
              rows={[
                [
                  "Snapshot root",
                  <span className="mono">
                    {short(j.terms.snapshot.data.root.$bytes)}
                    <CopyButton value={j.terms.snapshot.data.root.$bytes} />
                  </span>,
                ],
                [
                  "Job context",
                  <span className="mono">
                    {short(j.context.$bytes)}
                    <CopyButton value={j.context.$bytes} />
                  </span>,
                ],
                [
                  "Verification key",
                  <span className="mono">
                    {short(manifest.vkHash)}
                    <CopyButton value={manifest.vkHash} />
                  </span>,
                ],
                ["Circuit", "threshold_sum_v1 · Groth16 BN254"],
                [
                  "Proof digest",
                  j.proof_digest ? (
                    <span className="mono">
                      {short(j.proof_digest.$bytes)}
                      <CopyButton value={j.proof_digest.$bytes} />
                    </span>
                  ) : (
                    "No settled proof"
                  ),
                ],
              ]}
            />
            {j.status === 2 && (
              <><Button
                className="secondary"
                busy={verifying}
                onClick={() => void verifyProof()}
              >
                <ShieldCheck size={16} />
                Independently verify public proof
              </Button>{proofStatus && <p className="notice" role="status">{proofStatus}</p>}</>
            )}
            {verify.map((s) => (
              <p key={s} className="notice">
                <Check size={16} />
                {s}
              </p>
            ))}
            {!!error && <ErrorBox error={error} />}
          </Panel>
          <Panel title="Confirmed transactions">
            {receiptQuery.isPending && j.status !== 1 ? (
              <Skeleton rows={1} />
            ) : receiptQuery.error ? (
              <ErrorBox
                error={receiptQuery.error}
                retry={() => void receiptQuery.refetch()}
              />
            ) : (
              receiptQuery.data?.data.transactions.map((t) => (
                <Details
                  key={t.tx_hash}
                  rows={[
                    [
                      t.data.data.kind,
                      <a
                        className="text-link"
                        href={explorer(t.tx_hash)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {short(t.tx_hash)} ↗
                      </a>,
                    ],
                    ["Ledger", String(t.ledger)],
                  ]}
                />
              ))
            )}
            {j.status === 1 && (
              <p>
                Terminal receipt links become available after settlement or
                refund. The funded job state above is read directly from RPC.
              </p>
            )}
          </Panel>
        </div>
        <div className="stack sticky">
          <Panel title="Escrow breakdown">
            <div className="price" style={{ fontSize: 32 }}>
              {money(j.terms.price)}
              <small>test USDC</small>
            </div>
            <Details
              rows={[
                [j.status === 1 ? "Provider payout if settled" : "Provider payout", j.status === 3 ? "0.00 USDC" : `${money(j.terms.payout)} USDC`],
                [j.status === 1 ? "Protocol fee if settled" : "Protocol fee", j.status === 3 ? "0.00 USDC" : `${money(j.terms.fee)} USDC`],
                ["Funding source", j.terms.funding.tag],
                ["Created", time(j.terms.created_at)],
                ["Expiry", time(j.terms.expires_at)],
                [
                  "Buyer",
                  <span>
                    {short(j.terms.buyer)}
                    <CopyButton value={j.terms.buyer} />
                  </span>,
                ],
                [
                  "Provider",
                  <span>
                    {short(j.terms.provider)}
                    <CopyButton value={j.terms.provider} />
                  </span>,
                ],
              ]}
            />
            {j.status === 1 && (
              <>
                <p className="notice">
                  {expired
                    ? "The chain deadline has passed. Full escrow can now be refunded."
                    : `Expiry is evaluated on-chain. Last confirmed ledger time: ${ledgerTime ? time(ledgerTime) : "unavailable"}.`}
                </p>
                <TransactionAction
                  label="Refund full escrow"
                  method="refund_job"
                  scope={`job:${id}`}
                  args={() => ({ id: BigInt(id) })}
                  disabled={!expired}
                  description={`Return ${money(j.terms.price)} test USDC to the original ${j.terms.funding.tag === "Vault" ? "vault" : "buyer wallet"}. You pay only the XLM transaction fee.`}
                  onSuccess={() => void q.refetch()}
                />
              </>
            )}
            {j.status === 3 && (
              <p className="notice">
                Full escrow refunded to the original{" "}
                {j.terms.funding.tag === "Vault"
                  ? "vault. The gross allocation counter remains unchanged."
                  : "buyer wallet."}
              </p>
            )}
          </Panel>
          <Panel title="Share & export">
            <Button
              className="secondary"
              onClick={() =>
                download(`blindsignal-job-${id}.json`, {
                  deployment: manifest,
                  job: j,
                  receipt: receiptQuery.data ?? null,
                })
              }
            >
              <Download size={16} />
              Export receipt JSON
            </Button>
            <div style={{ marginTop: 12 }}>
              <CopyButton
                value={`https://blind-signal.vercel.app/receipts/${id}`}
                label="Copy receipt URL"
              />
              Copy public receipt link
            </div>
            {receipt && (
              <Button className="ghost" onClick={() => window.print()}>
                Print receipt
              </Button>
            )}
            <p style={{ fontSize: 11, marginTop: 16 }}>
              Provider self-attested synthetic data. Public answers and
              payments. Testnet setup has a single operator; no independent
              audit is claimed.
            </p>
          </Panel>
        </div>
      </div>
    </>
  );
}
