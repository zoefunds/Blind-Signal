"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Download, Wallet } from "lucide-react";
import { useWallet, WalletGate } from "./session";
import {
  Button,
  CopyButton,
  Details,
  Empty,
  ErrorBox,
  Field,
  PageTitle,
  Panel,
  Pill,
  Skeleton,
} from "./ui";
import { api, useApi, short, explorer, download, money } from "@/lib/api";
import { isHorizonBadSequence, isHorizonNotFound, savedTrustline, sequenceConsumed, verifiedTrustlineEnvelope } from "@/lib/trustline-intent";
import manifest from "../../../deployments/testnet.json";
type WalletStatus = {
  exists: boolean;
  hasTrustline: boolean;
  usdcBalance: string;
  balances: {
    asset_type: string;
    balance: string;
    limit?: string;
    buying_liabilities?: string;
    selling_liabilities?: string;
  }[];
  subentryCount?: number;
  reserve?: {
    asOfLedger: number;
    baseReserveStroops: string;
    feeStroops: string;
    spendableStroops: string;
    requiredStroops: string;
    shortfallStroops: string;
    canCreateTrustline: boolean;
  } | null;
};
export function Onboarding() {
  return (
    <>
      <PageTitle
        eyebrow="Wallet onboarding"
        title="Ready for your first signal"
        description="Set up your Testnet wallet in three steps. No seed phrase or private key is ever requested."
      />
      <WalletGate>
        <Funding />
      </WalletGate>
    </>
  );
}
function Funding() {
  const w = useWallet(),
    q = useApi<WalletStatus>(`/v1/wallets/${w.address}/status`, 15000),
    [busy, setBusy] = useState(""),
    [error, setError] = useState<unknown>(null),
    [hash, setHash] = useState(""),
    [signedXdr, setSignedXdr] = useState<string | null>(null),
    [stage, setStage] = useState<"SIGNED" | "PENDING">("PENDING"),
    [notFound, setNotFound] = useState(false);
  const trustlineKey = `bs-trustline:${w.address}`;
  function clearTrustlineIntent() {
    localStorage.removeItem(trustlineKey);
    setHash("");
    setSignedXdr(null);
    setStage("PENDING");
    setNotFound(false);
  }
  async function resolveBadSequence(error: unknown, envelope: string, txHash: string): Promise<boolean> {
    if (!isHorizonBadSequence(error)) return false;
    try {
      const signed = verifiedTrustlineEnvelope(envelope, txHash, w.address);
      const { Horizon } = await import("@stellar/stellar-sdk");
      const h = new Horizon.Server(manifest.horizonUrl);
      try {
        const record = await h.transactions().transaction(txHash).call();
        await q.refetch();
        clearTrustlineIntent();
        if (record.successful) w.notify("Original trustline transaction already confirmed");
        else setError(new Error("The prior trustline transaction failed on-chain. Review a new transaction."));
        return true;
      } catch (lookupError) {
        if (!isHorizonNotFound(lookupError)) throw lookupError;
      }
      const account = await h.loadAccount(w.address);
      if (!sequenceConsumed(account.sequence, signed.sequence)) {
        setError(new Error("The signed transaction has a sequence gap. Keep this hash and check account activity before retrying."));
        return true;
      }
      await q.refetch();
      clearTrustlineIntent();
      setError(new Error("Horizon rejected the saved transaction and the account sequence has advanced past it. That envelope can no longer execute; review the current trustline state before signing a new one."));
      return true;
    } catch {
      setError(new Error("Could not fully reconcile the rejected transaction. Its saved hash remains locked; check again before signing."));
      return true;
    }
  }
  async function fund() {
    setBusy("xlm");
    setError(null);
    try {
      await api("/v1/funding/xlm", {
        method: "POST",
        body: JSON.stringify({ address: w.address }),
      });
      await q.refetch();
      w.notify("Testnet account funded with XLM");
    } catch (e) {
      setError(e);
    } finally {
      setBusy("");
    }
  }
  async function trust() {
    setBusy("trust");
    setError(null);
    try {
      const signer = await w.signer();
      const latest = await q.refetch();
      if (latest.error) throw latest.error;
      if (!latest.data?.exists || latest.data.hasTrustline)
        throw new Error("The trustline state changed. Refresh your wallet status before signing.");
      if (!latest.data.reserve?.canCreateTrustline)
        throw new Error("Not enough spendable XLM for the USDC trustline reserve and network fee. Add Testnet XLM, then refresh your balance.");
      const { Horizon, TransactionBuilder, Operation, Asset } =
        await import("@stellar/stellar-sdk");
      const account = await new Horizon.Server(manifest.horizonUrl).loadAccount(w.address);
      const tx = new TransactionBuilder(account, {
        networkPassphrase: manifest.networkPassphrase,
        fee: "1000",
      })
        .addOperation(
          Operation.changeTrust({
            asset: new Asset("USDC", manifest.asset.issuer),
          }),
        )
        .setTimeout(120)
        .build();
      const signed = TransactionBuilder.fromXDR(
        await signer.signTransaction(tx.toXDR()),
        manifest.networkPassphrase,
      );
      const hex = (b: Uint8Array) =>
        Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
      if (hex(signed.hash()) !== hex(tx.hash()))
        throw new Error("Signed transaction intent changed");
      const txHash = hex(signed.hash());
      const signedEnvelope = signed.toXDR();
      verifiedTrustlineEnvelope(signedEnvelope, txHash, w.address);
      localStorage.setItem(trustlineKey, JSON.stringify({hash: txHash, signedXdr: signedEnvelope, stage: "SIGNED"}));
      setHash(txHash);
      setSignedXdr(signedEnvelope);
      setStage("SIGNED");
      setNotFound(false);
      w.notify("Trustline signed. Submit it explicitly on Testnet when ready.");
    } catch (e) {
      setError(e);
    } finally {
      setBusy("");
    }
  }
  async function reconcileTrustline() {
    setBusy("reconcile");
    setError(null);
    try {
      const { Horizon } = await import("@stellar/stellar-sdk");
      const record = await new Horizon.Server(manifest.horizonUrl)
        .transactions().transaction(hash).call();
      if (!record.successful) {
        clearTrustlineIntent();
        await q.refetch();
        throw new Error("The prior trustline transaction failed on-chain. Review and sign a new transaction.");
      }
      await q.refetch();
      clearTrustlineIntent();
      w.notify("Prior trustline transaction confirmed on Testnet");
    } catch (e) {
      if (isHorizonNotFound(e)) {
        if (stage === "SIGNED" && signedXdr) {
          try {
            const signed = verifiedTrustlineEnvelope(signedXdr, hash, w.address);
            if (signed.timeBounds?.maxTime && Number(signed.timeBounds.maxTime) <= Math.floor(Date.now() / 1000)) {
              const { Horizon } = await import("@stellar/stellar-sdk");
              const current = await new Horizon.Server(manifest.horizonUrl).loadAccount(w.address);
              const latest = await q.refetch();
              if (latest.error) throw latest.error;
              if (!sequenceConsumed(current.sequence, signed.sequence) && !latest.data?.hasTrustline) {
                clearTrustlineIntent();
                setError(new Error("The signed trustline expired without using its account sequence. Its hash was not found; review current terms and sign a fresh transaction."));
                return;
              }
            }
          } catch {
            // Keep the original hash locked if expiry, account sequence, or status cannot be verified.
          }
        }
        setNotFound(true);
        setError(new Error(stage === "SIGNED"
          ? "This signed trustline hash is not in Horizon. Its envelope remains saved. Submit it only while its time limit and account sequence are valid; if those checks fail, keep the hash for reconciliation."
          : "The signed transaction is not yet in Horizon. You can resubmit the identical saved envelope; this will not create a new intent."));
      } else setError(e);
    } finally {
      setBusy("");
    }
  }
  async function resubmitTrustline() {
    if (!signedXdr || (stage !== "SIGNED" && !notFound)) return;
    setBusy("resubmit");
    setError(null);
    try {
      const signer = await w.signer();
      if (signer.publicKey !== w.address)
        throw new Error("Reconnect the original Testnet wallet before recovery.");
      const signed = verifiedTrustlineEnvelope(signedXdr, hash, w.address);
      if (stage === "SIGNED") {
        const latest = await q.refetch();
        if (latest.error) throw latest.error;
        if (!latest.data?.exists || latest.data.hasTrustline)
          throw new Error("The official USDC trustline state changed. Check the saved transaction hash before making a new request.");
        if (!latest.data.reserve?.canCreateTrustline)
          throw new Error("Not enough spendable XLM to submit this signed trustline. Add Testnet XLM and retry the same envelope.");
        if (!signed.timeBounds?.maxTime || Number(signed.timeBounds.maxTime) <= Math.floor(Date.now() / 1000))
          throw new Error("The signed trustline has expired. Keep its hash and reconcile before signing a new transaction.");
      }
      const { Horizon } = await import("@stellar/stellar-sdk");
      const h = new Horizon.Server(manifest.horizonUrl);
      try {
        const record = await h.transactions().transaction(hash).call();
        if (!record.successful) {
          clearTrustlineIntent();
          throw new Error("The original transaction failed on-chain. Review a new trustline request.");
        }
        await q.refetch();
        clearTrustlineIntent();
        w.notify("Original trustline transaction already confirmed");
        return;
      } catch (e) {
        if (!isHorizonNotFound(e)) throw e;
      }
      if (stage === "SIGNED") {
        const current = await h.loadAccount(w.address);
        if (sequenceConsumed(current.sequence, signed.sequence))
          throw new Error("The signed trustline account sequence has already been used while its hash is unresolved. Keep this hash and reconcile before signing again.");
      }
      localStorage.setItem(trustlineKey, JSON.stringify({hash, signedXdr, stage: "PENDING"}));
      setStage("PENDING");
      setNotFound(false);
      await h.submitTransaction(signed);
      await q.refetch();
      clearTrustlineIntent();
      w.notify("Saved trustline transaction confirmed on Testnet");
    } catch (e) {
      if (!(await resolveBadSequence(e, signedXdr, hash))) setError(e);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    const saved = savedTrustline(localStorage.getItem(`bs-trustline:${w.address}`));
    setHash(saved?.hash ?? "");
    setSignedXdr(saved?.signedXdr ?? null);
    setStage(saved?.stage ?? "PENDING");
    setNotFound(false);
  }, [w.address]);
  if (q.isPending) return <Skeleton />;
  if (q.error)
    return <ErrorBox error={q.error} retry={() => void q.refetch()} />;
  const a = q.data!;
  return (
    <div className="split">
      <div className="stack">
        {!!error && <ErrorBox error={error} retry={() => void q.refetch()} />}
        <Panel title="01 · Fund the account with XLM">
          <Pill tone={a.exists ? "success" : "warning"}>
            {a.exists ? "Account funded" : "Account not created"}
          </Pill>
          <p style={{ margin: "15px 0" }}>
            Friendbot creates your Testnet account with XLM for reserve and
            network fees. It does not supply USDC.
          </p>
          <Button
            busy={busy === "xlm"}
            disabled={a.exists}
            onClick={() => void fund()}
          >
            {a.exists ? "XLM account ready" : "Request Testnet XLM"}
          </Button>
        </Panel>
        <Panel title="02 · Establish the official USDC trustline">
          <Pill tone={a.hasTrustline ? "success" : "warning"}>
            {a.hasTrustline ? "Trustline confirmed" : "Trustline required"}
          </Pill>
          <p style={{ margin: "15px 0" }}>
            Your wallet will request approval for a classic Stellar trustline to
            Circle’s official Testnet issuer. A trustline increases the
            account’s XLM reserve requirement.
          </p>
          {a.exists && !a.hasTrustline && (a.reserve ? <p className="notice" role="status">
            Spendable XLM: {money(a.reserve.spendableStroops)}. A new trustline needs {money(a.reserve.requiredStroops)} XLM for the live base reserve plus this transaction&apos;s configured fee budget (ledger {a.reserve.asOfLedger}).
            {!a.reserve.canCreateTrustline && <> Add at least {money(a.reserve.shortfallStroops)} XLM, then refresh this balance.</>}
          </p> : <p className="notice" role="alert">The live reserve check is unavailable. Refresh wallet status before signing a trustline.</p>)}
          <Button
            busy={busy === "trust"}
            disabled={!a.exists || a.hasTrustline || !!hash || !a.reserve?.canCreateTrustline}
            onClick={() => void trust()}
          >
            {a.hasTrustline
              ? "USDC trustline ready"
              : hash
                ? "Check prior transaction before retrying"
                : "Review & sign trustline"}
          </Button>
          {hash && (
            <>
              {stage === "SIGNED" && <p className="notice" role="status">Your wallet returned a signature. BlindSignal has not submitted this trustline. Submitting will reserve XLM for the official Circle Testnet USDC asset. Review your wallet address, issuer and network below, then choose Submit.</p>}
              <p>
                <a
                  className="text-link"
                  href={explorer(hash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Inspect trustline transaction ↗
                </a>
              </p>
              <Button
                className="secondary"
                busy={busy === "reconcile"}
                disabled={!!busy}
                onClick={() => void reconcileTrustline()}
              >
                Reconcile transaction
              </Button>
              {(stage === "SIGNED" || notFound) && signedXdr && (
                <Button
                  className="secondary"
                  busy={busy === "resubmit"}
                  disabled={!!busy}
                  onClick={() => void resubmitTrustline()}
                >
                  {stage === "SIGNED" ? "Submit signed trustline on Testnet" : "Resubmit identical signed transaction"}
                </Button>
              )}
              {notFound && !signedXdr && <p className="notice">This older pending record has no saved envelope. Keep its hash and check again before signing anything new.</p>}
            </>
          )}
        </Panel>
        <Panel title="03 · Get Testnet USDC">
          <p>
            After the official USDC trustline is confirmed, open Circle&apos;s public faucet. Select USDC and Stellar Testnet, paste the public address below, and submit the request there. Circle controls availability and limits.
          </p>
          {a.hasTrustline && a.usdcBalance === "0.0000000" && <p className="notice">A faucet request confirmation is not an on-chain transfer. Refresh this balance until the official USDC arrives. If it stays at zero, check Circle&apos;s current limits and request status; Friendbot supplies XLM only.</p>}
          <div className="notice break">
            {w.address}
            <CopyButton value={w.address} />
          </div>
          <a
            className="button secondary"
            href="https://faucet.circle.com/"
            target="_blank"
            rel="noreferrer"
          >
            Open Circle faucet <ArrowUpRight size={16} />
          </a>
          <Button
            className="ghost"
            busy={q.isFetching}
            onClick={() => void q.refetch()}
          >
            Refresh balance
          </Button>
        </Panel>
      </div>
      <Panel title="Connected account">
        <Details
          rows={[
            [
              "Address",
              <span>
                {short(w.address)}
                <CopyButton value={w.address} />
              </span>,
            ],
            ["Network", "Stellar Testnet"],
            [
              "XLM balance",
              a.balances.find((b) => b.asset_type === "native")?.balance ?? "0",
            ],
            ["USDC balance", a.hasTrustline ? a.usdcBalance : "Trustline not established"],
            [
              "Asset issuer",
              <span>
                {short(manifest.asset.issuer)}
                <CopyButton value={manifest.asset.issuer} />
              </span>,
            ],
          ]}
        />
        <p className="notice">
          Test assets have no monetary value. Always verify Testnet in your
          wallet before signing.
        </p>
        <Link href="/marketplace" className="button">
          Explore marketplace <ArrowUpRight size={16} />
        </Link>
      </Panel>
    </div>
  );
}
type Profile = {
  address: string;
  display_name: string;
  bio: string;
  reduced_motion: boolean;
  compact_tables: boolean;
  notifications_seen_at: string;
};
export function AccountPage({ settings = false }: { settings?: boolean }) {
  return (
    <>
      <PageTitle
        eyebrow="Your workspace"
        title={settings ? "Settings" : "Profile"}
        description={
          settings
            ? "Control your account, accessibility, and display preferences."
            : "A wallet-based identity. Your profile settings stay associated with this deployment."
        }
      />
      <WalletGate auth>
        <ProfileForm settings={settings} />
      </WalletGate>
    </>
  );
}
function ProfileForm({ settings }: { settings: boolean }) {
  const w = useWallet(),
    q = useApi<Profile>("/v1/me");
  const [form, setForm] = useState<Profile | null>(null),
    [busy, setBusy] = useState(false),
    [signingOut, setSigningOut] = useState(false),
    [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (q.data) {
      setForm(q.data);
      document.documentElement.dataset.reducedMotion = String(
        q.data.reduced_motion,
      );
      document.documentElement.dataset.compact = String(q.data.compact_tables);
    }
  }, [q.data]);
  async function save() {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      await api("/v1/me", {
        method: "PATCH",
        headers: { "x-csrf-token": w.csrf },
        body: JSON.stringify({
          display_name: form.display_name,
          bio: form.bio,
          reduced_motion: form.reduced_motion,
          compact_tables: form.compact_tables,
        }),
      });
      await q.refetch();
      w.notify("Preferences saved");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  if (q.isPending) return <Skeleton rows={2} />;
  if (q.error || !form)
    return <ErrorBox error={q.error} retry={() => void q.refetch()} />;
  return (
    <div className="split">
      <Panel title={settings ? "Accessibility & display" : "Your profile"}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="stack">
            {!settings ? (
              <>
                <Field
                  label="Display name"
                  hint="Maximum 64 characters. This is a profile label, not a verified identity."
                >
                  <input
                    maxLength={64}
                    value={form.display_name}
                    onChange={(e) =>
                      setForm({ ...form, display_name: e.target.value })
                    }
                  />
                </Field>
                <Field
                  label="Bio"
                  hint="Do not include private records, wallet secrets, or sensitive personal information."
                >
                  <textarea
                    maxLength={280}
                    rows={4}
                    value={form.bio}
                    onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  />
                </Field>
              </>
            ) : (
              <>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={form.reduced_motion}
                    onChange={(e) =>
                      setForm({ ...form, reduced_motion: e.target.checked })
                    }
                  />
                  <span>
                    Reduce interface motion
                    <small style={{ display: "block" }}>
                      System reduced-motion preferences are always respected.
                    </small>
                  </span>
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={form.compact_tables}
                    onChange={(e) =>
                      setForm({ ...form, compact_tables: e.target.checked })
                    }
                  />
                  <span>Compact data tables</span>
                </label>
              </>
            )}
            {!!error && <ErrorBox error={error} />}
            <Button type="submit" busy={busy}>
              Save changes
            </Button>
          </div>
        </form>
      </Panel>
      <div className="stack">
        <Panel title="Wallet & network">
          <Details
            rows={[
              [
                "Wallet",
                <span>
                  {short(w.address)}
                  <CopyButton value={w.address} />
                </span>,
              ],
              ["Network", "Stellar Testnet only"],
              ["Session", "Wallet ownership verified"],
              ["Deployment", short(manifest.deploymentId)],
            ]}
          />
          <Link className="text-link" href="/onboarding">
            Balances & funding →
          </Link>
          <Button className="secondary" busy={signingOut} onClick={async () => {
            setSigningOut(true);
            setError(null);
            try { await w.disconnect(); }
            catch (e) { setError(e); w.notify("Sign-out could not reach the API. Your session remains active; try again."); }
            finally { setSigningOut(false); }
          }}>
            Disconnect wallet
          </Button>
        </Panel>
        <Panel title="Your data">
          <p>
            Export your saved profile preferences. Financial records are public
            on Stellar and cannot be removed by disconnecting.
          </p>
          <Button
            className="ghost"
            onClick={() => download("blindsignal-profile.json", form)}
          >
            <Download size={16} />
            Export preferences
          </Button>
        </Panel>
      </div>
    </div>
  );
}
export function Notifications() {
  return (
    <>
      <PageTitle
        eyebrow="Activity inbox"
        title="Notifications"
        description="Confirmed contract events related to your connected wallet. No simulated activity."
      />
      <WalletGate auth>
        <NotificationList />
      </WalletGate>
    </>
  );
}
function NotificationList() {
  const w = useWallet(),
    [cursors, setCursors] = useState<string[]>([]),
    q = useApi<{
      data: {
        id: string;
        tx_hash: string;
        ledger: number;
        data: { data: { id: string; kind: string } };
      }[];
      readThroughLedger: number;
      hasUnread: boolean;
      hasMore: boolean;
      nextCursor: string | null;
    }>(`/v1/me/notifications?limit=20${cursors.length ? `&cursor=${encodeURIComponent(cursors[cursors.length - 1])}` : ""}`, 15000),
    [error, setError] = useState<unknown>(null),
    [marking, setMarking] = useState(false);
  return (
    <>
      {!!error && <ErrorBox error={error} />}
      <div className="form-actions" style={{ marginBottom: 20 }}>
        <Button
          className="secondary"
          busy={marking}
          disabled={!q.data?.hasUnread}
          onClick={async () => {
            setMarking(true);
            setError(null);
            try {
              await api("/v1/me/notifications/read", {
                method: "POST",
                headers: { "x-csrf-token": w.csrf },
              });
              await q.refetch();
              w.notify("Notifications marked as read");
            } catch (e) {
              setError(e);
            } finally {
              setMarking(false);
            }
          }}
        >
          Mark all as read
        </Button>
      </div>
      {q.isPending ? (
        <Skeleton />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : !q.data?.data.length && !cursors.length ? (
        <Empty
          title="You’re all caught up"
          href="/marketplace"
          label="Explore services"
        >
          Your funded, settled, and refunded queries will appear here.
        </Empty>
      ) : (
        <div className="stack">
          {!q.data?.data.length && <p className="notice">No notifications remain on this page. Return to the previous page.</p>}
          {q.data.data.map((n) => (
            <Panel key={n.id}>
              <div className="panel-heading">
                <h2>
                  Query #{n.data.data.id} ·{" "}
                  {n.data.data.kind.replaceAll("_", " ")}
                </h2>
                <Pill tone={n.ledger > q.data.readThroughLedger ? "warning" : "success"}>
                  {n.ledger > q.data.readThroughLedger ? "New" : "Read"}
                </Pill>
              </div>
              <p>Recorded at ledger {n.ledger.toLocaleString()}.</p>
              <Link className="text-link" href={`/jobs/${n.data.data.id}`}>
                View query →
              </Link>
              <a
                className="text-link"
                style={{ marginLeft: 20 }}
                href={explorer(n.tx_hash)}
                target="_blank"
                rel="noreferrer"
              >
                Transaction ↗
              </a>
            </Panel>
          ))}
          <div className="form-actions" aria-label="Notification pages">
            <Button className="secondary" disabled={!cursors.length} onClick={() => setCursors((previous) => previous.slice(0, -1))}>Previous</Button>
            <span>Page {cursors.length + 1}</span>
            <Button className="secondary" disabled={!q.data.hasMore || !q.data.nextCursor} onClick={() => { if (q.data.nextCursor) setCursors((previous) => [...previous, q.data!.nextCursor!]); }}>Next</Button>
          </div>
        </div>
      )}
    </>
  );
}
