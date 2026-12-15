"use client";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Database,
  LockKeyhole,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Panel, Pill, Stat, IndexStatus } from "./ui";
import { useApi, type Envelope, money } from "@/lib/api";
export function Landing() {
  const stats = useApi<
    Envelope<{
      services: string;
      settled: string;
      volume_atomic: string;
      refunded: string;
    }>
  >("/v1/explorer/stats", 30000);
  return (
    <>
      <section className="hero">
        <div>
          <Pill tone="success">
            <span className="status-dot" />
            PRIVATE INTELLIGENCE. VERIFIED ON STELLAR.
          </Pill>
          <h1>
            Buy answers.
            <br />
            <span>Not data.</span>
          </h1>
          <p className="lede">
            Purchase cryptographically verified intelligence from private
            datasets. Stellar Testnet settles only when a valid proof satisfies
            the job.
          </p>
          <div className="hero-actions">
            <Link href="/marketplace" className="button">
              Explore marketplace <ArrowRight size={17} />
            </Link>
            <Link href="/demo" className="button secondary">
              Run live demo <ArrowUpRight size={16} />
            </Link>
          </div>
          <p style={{ fontSize: 11, marginTop: 22 }}>
            The data stays private. The proof does the talking.
          </p>
        </div>
        <div className="architecture">
          <p className="eyebrow">ARCHITECTURE · NOT A TRANSACTION</p>
          <div className="architecture-flow">
            <div className="architecture-node">
              <Database size={25} />
              <strong>Private records</strong>
              <small>16 values · one secret salt</small>
            </div>
            <div className="architecture-line" />
            <div className="architecture-node">
              <LockKeyhole size={25} />
              <strong>Local proof</strong>
              <small>Records never leave the provider</small>
            </div>
          </div>
          <div className="architecture-flow" style={{ marginTop: 22 }}>
            <div className="architecture-node">
              <ShieldCheck size={25} />
              <strong>On-chain verification</strong>
              <small>Immutable job. Real cryptography.</small>
            </div>
            <div className="architecture-line" />
            <div className="architecture-node">
              <Wallet size={25} />
              <strong>USDC settlement</strong>
              <small>Atomic. Only after a valid proof.</small>
            </div>
          </div>
          <p className="architecture-caption">No valid proof. No payment.</p>
        </div>
      </section>
      <section className="landing-section">
        <p className="eyebrow">THE NETWORK, AS IT IS</p>
        {stats.data ? (
          <>
            <div className="stats">
              <Stat
                label="Active services"
                value={stats.data.data.services}
                detail="Registered on Stellar Testnet"
              />
              <Stat
                label="Verified settlements"
                value={stats.data.data.settled}
                detail="Confirmed on-chain proofs"
              />
              <Stat
                label="Settled volume"
                value={`${money(stats.data.data.volume_atomic)} USDC`}
                detail="Test assets · no monetary value"
              />
              <Stat
                label="Refunded queries"
                value={stats.data.data.refunded}
                detail="Confirmed full escrow refunds"
              />
            </div>
            <IndexStatus data={stats.data} />
          </>
        ) : (
          <p>
            {stats.isPending
              ? "Reading live network activity…"
              : "Live network statistics are temporarily unavailable."}
          </p>
        )}
      </section>
      <section className="landing-section">
        <p className="eyebrow">A SMALL ANSWER. A STRONG GUARANTEE.</p>
        <h2>Get certainty without the disclosure.</h2>
        <div className="grid three">
          {[
            [
              "01",
              "Ask a precise question",
              "Choose an approved inventory or revenue threshold. Your escrow binds the snapshot, price, deadline, and computation.",
            ],
            [
              "02",
              "Let the mathematics speak",
              "The provider generates a zero-knowledge proof locally. Neither their individual records nor the exact total is shared.",
            ],
            [
              "03",
              "Settle on proof, or refund",
              "A valid YES or NO releases payment. An expired, unsettled job returns the full escrow to its original funding source.",
            ],
          ].map(([n, t, d]) => (
            <div className="landing-step" key={n}>
              <span className="number">{n}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="landing-section">
        <div className="grid two">
          <Panel title="Intelligence for your next decision">
            <h2>Can this supplier fulfill the order?</h2>
            <p style={{ margin: "16px 0" }}>
              Verify whether a committed inventory meets your threshold. Or ask
              whether a synthetic revenue snapshot meets an approved revenue
              tier.
            </p>
            <Link href="/marketplace" className="text-link">
              Discover available computations <ArrowRight size={16} />
            </Link>
          </Panel>
          <Panel title="Built for constrained autonomy">
            <h2>Delegate a budget. Keep control.</h2>
            <p style={{ margin: "16px 0" }}>
              Give your agent a service allowlist, per-query limit, lifetime
              allocation cap, and expiry. Revoke its permissions on-chain
              whenever you need.
            </p>
            <Link href="/agents" className="text-link">
              Explore agent vaults <ArrowRight size={16} />
            </Link>
          </Panel>
        </div>
      </section>
      <section className="landing-section">
        <div className="grid two">
          <div>
            <p className="eyebrow">VERIFIABLE BY DESIGN</p>
            <h2>Inspect every guarantee.</h2>
            <p style={{ margin: "18px 0" }}>
              Open contracts. Public proof receipts. Real Testnet settlement
              evidence. A proof confirms computation against a snapshot; it does
              not authenticate the provider’s source data.
            </p>
            <Link className="button secondary" href="/docs">
              Read the developer docs <ArrowUpRight size={16} />
            </Link>
          </div>
          <pre className="code">{`const client = new BlindSignalClient(manifest, signer);\nconst quote = await client.quote(serviceId, threshold);\nconst funded = await client.createDirectJob(quote);\n// SUCCESS is returned only after ledger confirmation.\nconst receipt = await client.verifyReceipt(jobId);`}</pre>
        </div>
      </section>
    </>
  );
}
