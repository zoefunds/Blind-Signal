"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Boxes,
  ChartNoAxesCombined,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  useApi,
  type Envelope,
  type Service,
  money,
  short,
  time,
} from "@/lib/api";
import {
  Button,
  CopyButton,
  Details,
  Empty,
  ErrorBox,
  Field,
  IndexStatus,
  PageTitle,
  Panel,
  Pill,
  Skeleton,
} from "./ui";
import { TransactionAction } from "./session";
import manifest from "../../../deployments/testnet.json";
function usdcAtomic(balance: string) {
  if (!/^\d+(?:\.\d{1,7})?$/.test(balance))
    throw new Error("Wallet returned an invalid USDC balance. Refresh and try again.");
  const [whole, fraction = ""] = balance.split(".");
  return BigInt(whole) * 10_000_000n + BigInt(fraction.padEnd(7, "0"));
}
function priceFilterAtomic(value: string) {
  if (!/^(0|[1-9][0-9]{0,8})(?:\.[0-9]{1,7})?$/.test(value))
    throw new Error("Enter a maximum price in test USDC with up to seven decimal places.");
  const [whole, fraction = ""] = value.split(".");
  return (BigInt(whole) * 10_000_000n + BigInt(fraction.padEnd(7, "0"))).toString();
}
export function ServiceCard({ service: s }: { service: Service }) {
  const refundDemo = String(s.id) === manifest.demoTimeoutServiceId;
  const observedAt = s.snapshot?.data.observed_at;
  const stale = !observedAt ||
    Number(observedAt) + Number(s.terms.max_age) < Date.now() / 1000;
  return (
    <Link href={`/marketplace/${s.id}`} className="panel service-card">
      <div className="card-top">
        <span
          className={`template-icon ${s.terms.template_id === 2 ? "purple" : ""}`}
        >
          {s.terms.template_id === 1 ? (
            <Boxes size={22} />
          ) : (
            <ChartNoAxesCombined size={22} />
          )}
        </span>
        <Pill tone={refundDemo ? "warning" : "proof"}>
          <ShieldCheck size={11} />
          {refundDemo ? "Refund walkthrough" : "Proof required"}
        </Pill>
      </div>
      <div>
        <h2>{s.metadata?.title ?? `Threshold service #${s.id}`}</h2>
        <p>
          {s.metadata?.scope.sku
            ? `Inventory coverage for ${s.metadata.scope.sku}`
            : s.metadata?.scope.period
              ? `Revenue coverage · ${s.metadata.scope.period}`
              : "A fixed, committed 16-slot threshold computation."}
        </p>
      </div>
      <div className="service-meta">
        <span className="avatar-dot" style={{ width: 14, height: 14 }} />
        {short(s.provider, 5)}
        <span>· {s.terms.thresholds.length} approved tiers</span>
        <span>· {s.metadata?.scope.slots.length ?? 16} slots</span>
      </div>
      {refundDemo && <p className="notice">No provider proof is scheduled for this synthetic demo. Its full escrow becomes refundable after the on-chain deadline.</p>}
      <div className="service-meta">
        <Pill>
          {s.metadata?.provenance === "PROVIDER_SELF_ATTESTED_SYNTHETIC"
            ? "Synthetic demo"
            : "Provider self-attested"}
        </Pill>
        <span>Snapshot v{s.latest}</span>
        <Pill tone={stale ? "warning" : "success"}>
          {stale ? "Stale snapshot" : "Fresh snapshot"}
        </Pill>
      </div>
      <p className="service-meta">
        {observedAt ? `Observed ${time(observedAt)}` : "No snapshot published"}
      </p>
      <div className="card-bottom">
        <div className="price">
          {money(s.terms.price)}
          <small>test USDC / query</small>
        </div>
        <span className="icon-button">
          <ArrowUpRight size={17} />
        </span>
      </div>
    </Link>
  );
}
export function Marketplace() {
  const params = useSearchParams(),
    router = useRouter();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [provider, setProvider] = useState(params.get("provider") ?? "");
  const [maxPrice, setMaxPrice] = useState(params.get("maxPrice") ?? "");
  const [filterError, setFilterError] = useState("");
  const template = params.get("template") ?? "",
    sort = params.get("sort") ?? "newest",
    cursor = params.get("cursor") ?? "0",
    freshness = params.get("freshness") ?? "",
    appliedProvider = params.get("provider") ?? "",
    appliedMaxPrice = params.get("maxPrice") ?? "",
    invalidPrice = !!appliedMaxPrice && !/^(0|[1-9][0-9]{0,8})(?:\.[0-9]{1,7})?$/.test(appliedMaxPrice);
  useEffect(() => setProvider(appliedProvider), [appliedProvider]);
  useEffect(() => setMaxPrice(appliedMaxPrice), [appliedMaxPrice]);
  function update(k: string, v: string) {
    const q = new URLSearchParams(params.toString());
    if (v) q.set(k, v);
    else q.delete(k);
    if (k !== "cursor") q.delete("cursor");
    router.replace(`/marketplace?${q}`, { scroll: false });
  }
  useEffect(() => {
    const t = setTimeout(() => {
      if (search !== (params.get("search") ?? "")) update("search", search);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const query = new URLSearchParams({
    active: "true",
    sort,
    cursor,
    limit: "12",
    ...(template ? { template } : {}),
    ...(appliedProvider ? { provider: appliedProvider } : {}),
    ...(params.get("search") ? { search: params.get("search")! } : {}),
    ...(freshness ? { freshness } : {}),
    ...(appliedMaxPrice && !invalidPrice ? { maxPriceAtomic: priceFilterAtomic(appliedMaxPrice) } : {}),
  });
  const q = useApi<Envelope<Service[]>>(invalidPrice ? null : `/v1/services?${query}`, 30000);
  return (
    <>
      <PageTitle
        eyebrow="Private data. Public proof."
        title="Intelligence marketplace"
        description="Ask the question you need answered. Leave the underlying data where it belongs."
        action={
          <Link href="/provider/services/new" className="button secondary">
            Publish a service <ArrowUpRight size={16} />
          </Link>
        }
      />
      <div className="notice">
        <ShieldCheck size={18} />
        <div>
          <strong>No valid proof. No payment.</strong>
          <p>
            Every answer is verified on Stellar before escrow settles. Both YES
            and NO are billable results.
          </p>
        </div>
      </div>
      <div className="toolbar marketplace-toolbar">
        <div className="search">
          <Search size={17} />
          <input
            aria-label="Search services"
            placeholder="Search datasets, use cases, or services…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Query template"
          value={template}
          onChange={(e) => update("template", e.target.value)}
        >
          <option value="">All templates</option>
          <option value="1">Inventory</option>
          <option value="2">Revenue</option>
        </select>
        <select
          aria-label="Sort services"
          value={sort}
          onChange={(e) => update("sort", e.target.value)}
        >
          <option value="newest">Newest first</option>
          <option value="price">Price: low to high</option>
        </select>
        <select
          aria-label="Snapshot freshness"
          value={freshness}
          onChange={(e) => update("freshness", e.target.value)}
        >
          <option value="">Any snapshot age</option>
          <option value="fresh">Fresh snapshots</option>
          <option value="stale">Stale snapshots</option>
        </select>
      </div>
      <form className="marketplace-filters" onSubmit={(event) => {
        event.preventDefault();
        try {
          if (provider && !/^G[A-Z2-7]{55}$/.test(provider)) throw new Error("Enter a complete Stellar provider address.");
          if (maxPrice) priceFilterAtomic(maxPrice);
          const next = new URLSearchParams(params.toString());
          if (provider) next.set("provider", provider); else next.delete("provider");
          if (maxPrice) next.set("maxPrice", maxPrice); else next.delete("maxPrice");
          next.delete("cursor");
          setFilterError("");
          router.replace(`/marketplace?${next}`, { scroll: false });
        } catch (error) {
          setFilterError(error instanceof Error ? error.message : "Check the filter values.");
        }
      }}>
        <Field label="Provider address" hint="Exact public Stellar address">
          <input value={provider} onChange={(event) => setProvider(event.target.value.trim().toUpperCase())} maxLength={56} placeholder="G…" />
        </Field>
        <Field label="Maximum price" hint="Test USDC per query">
          <input value={maxPrice} onChange={(event) => setMaxPrice(event.target.value.trim())} inputMode="decimal" placeholder="Any price" />
        </Field>
        <Button type="submit" className="secondary">Apply filters</Button>
        <Link href="/marketplace" className="text-link">Clear filters</Link>
        {filterError && <p className="error-text" role="alert">{filterError}</p>}
      </form>
      {invalidPrice ? (
        <ErrorBox error={new Error("The maximum price in this URL is invalid. Clear filters and try again.")} />
      ) : q.isPending ? (
        <Skeleton rows={6} />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : !q.data?.data.length ? (
        <Empty
          title="No matching signals"
          href="/marketplace"
          label="Reset filters"
        >
          Try a different search or template. Only registered services appear
          here.
        </Empty>
      ) : (
        <div className="grid three">
          {q.data.data.map((s) => (
            <ServiceCard key={s.id} service={s} />
          ))}
        </div>
      )}
      <IndexStatus data={q.data} />
      <div className="form-actions">
        {cursor !== "0" && (
          <Button
            className="secondary"
            onClick={() =>
              update("cursor", String(Math.max(0, Number(cursor) - 12)))
            }
          >
            Previous
          </Button>
        )}
        {q.data?.nextCursor != null && (
          <Button
            className="secondary"
            onClick={() => update("cursor", String(q.data!.nextCursor))}
          >
            Next services <ArrowRight size={15} />
          </Button>
        )}
      </div>
    </>
  );
}
export function ServiceDetail({ id }: { id: string }) {
  const [historyPages, setHistoryPages] = useState<string[]>([]);
  useEffect(() => setHistoryPages([]), [id]);
  const beforeVersion = historyPages.at(-1);
  const router = useRouter(),
    q = useApi<Envelope<Service>>(`/v1/services/${id}`, 20000),
    history = useApi<Envelope<NonNullable<Service["snapshot"]>[]> & {nextBeforeVersion:string|null}>(
      `/v1/services/${id}/snapshots?limit=12${beforeVersion ? `&beforeVersion=${beforeVersion}` : ""}`,
    ),
    presence = useApi<{online:boolean;lastSeen:string|null;source:string}>(
      q.data ? `/v1/providers/${q.data.data.provider}/presence` : null,15000,
    );
  const [threshold, setThreshold] = useState("");
  const chosen = threshold || q.data?.data.terms.thresholds[0] || "";
  if (q.isPending) return <Skeleton />;
  if (q.error || !q.data)
    return <ErrorBox error={q.error} retry={() => void q.refetch()} />;
  const s = q.data.data;
  const refundDemo = String(s.id) === manifest.demoTimeoutServiceId;
  const price = BigInt(s.terms.price);
  const protocolFee = (price * 200n) / 10000n;
  const providerPayout = price - protocolFee;
  const stale =
    !s.snapshot ||
    Number(s.snapshot.data.observed_at) + Number(s.terms.max_age) <
      Date.now() / 1000;
  return (
    <>
      <Link href="/marketplace" className="text-link">
        ← Back to marketplace
      </Link>
      <PageTitle
        eyebrow={
          s.terms.template_id === 1
            ? "Inventory intelligence"
            : "Financial intelligence"
        }
        title={s.metadata?.title ?? `Service #${id}`}
        description={
          s.metadata?.description ??
          "A registered threshold computation over a committed private snapshot."
        }
      />
      {refundDemo && <div className="notice" role="status"><strong>Explicit refund walkthrough.</strong> No provider proof is scheduled for this synthetic service. If you purchase it, your full test USDC escrow becomes refundable after the on-chain deadline; you must submit the refund transaction.</div>}
      <div className="split">
        <div className="stack">
          <Panel title="Choose your question">
            <Pill tone="proof">Groth16 · threshold_sum_v1</Pill>
            <h2 style={{ marginTop: 20 }}>
              Is the total {s.terms.template_id === 1 ? "inventory" : "revenue"}{" "}
              at least…
            </h2>
            <div className="tier-options">
              {s.terms.thresholds.map((t) => (
                <button
                  aria-pressed={chosen === t}
                  key={t}
                  onClick={() => setThreshold(t)}
                >
                  {BigInt(t).toLocaleString()}{" "}
                  {s.terms.template_id === 1 ? "units" : "cents"}
                </button>
              ))}
            </div>
            <p>
              Approved thresholds are fixed for this service. Answers are public
              and may reveal information across repeated queries.
            </p>
          </Panel>
          <Panel title="Scope & provenance">
            <Details
              rows={[
                [
                  "Provider",
                  <span className="mono">
                    {short(s.provider)}
                    <CopyButton value={s.provider} />
                  </span>,
                ],
                [
                  "Coverage",
                  s.metadata?.scope.sku ??
                    s.metadata?.scope.period ??
                    "Registered scope",
                ],
                ["Slots", String(s.metadata?.scope.slots.length ?? 16)],
                [
                  "Units",
                  s.terms.template_id === 1
                    ? "Whole inventory units"
                    : "USD cents",
                ],
                ["Provenance", "Provider self-attested · synthetic"],
                [
                  "Scope hash",
                  <span className="mono">
                    {short(s.terms.scope_hash.$bytes)}
                    <CopyButton value={s.terms.scope_hash.$bytes} />
                  </span>,
                ],
              ]}
            />
            <div className="grid two" style={{ marginTop: 20 }}>
              <div>
                <h3>What is proven</h3>
                <p>
                  The answer follows from all 16 committed values, the
                  registered scope, and your exact job terms.
                </p>
              </div>
              <div>
                <h3>What is not proven</h3>
                <p>
                  Real-world truth, source completeness, or authenticity of the
                  provider’s records.
                </p>
              </div>
            </div>
          </Panel>
          <Panel title="Snapshot history">
            {history.isPending ? (
              <Skeleton rows={1} />
            ) : history.error ? (
              <ErrorBox
                error={history.error}
                retry={() => void history.refetch()}
              />
            ) : (
              history.data?.data.map((snap) => (
                <Details
                  key={snap.data.version}
                  rows={[
                    [`Version ${snap.data.version}`, time(snap.registered_at)],
                    ["Observed", time(snap.data.observed_at)],
                    [
                      "Commitment",
                      <span className="mono">
                        {short(snap.data.root.$bytes)}
                        <CopyButton value={snap.data.root.$bytes} />
                      </span>,
                    ],
                  ]}
                />
              ))
            )}
            {history.data?.data.length === 0 && (
              <p>{beforeVersion ? "No older snapshots in this indexed history." : "No snapshots registered yet."}</p>
            )}
            <IndexStatus data={history.data} />
            <div className="form-actions" aria-label="Snapshot history pages">
              {historyPages.length > 0 && <Button className="secondary" onClick={() => setHistoryPages(pages => pages.slice(0, -1))}>Newer snapshots</Button>}
              {history.data?.nextBeforeVersion && <Button className="secondary" onClick={() => setHistoryPages(pages => [...pages, history.data!.nextBeforeVersion!])}>Older snapshots</Button>}
            </div>
          </Panel>
        </div>
        <Panel title="Your query" className="sticky">
          <div className="price" style={{ fontSize: 34 }}>
            {money(s.terms.price)}
            <small>test USDC</small>
          </div>
          <Details
            rows={[
              [
                "Threshold",
                `${chosen} ${s.terms.template_id === 1 ? "units" : "cents"}`,
              ],
              [
                "Provider payout",
                `${money(providerPayout)} USDC`,
              ],
              [
                "Protocol fee · 2%",
                `${money(protocolFee)} USDC`,
              ],
              ["Maximum wait", `${s.terms.timeout} seconds`],
              ["Snapshot", `v${s.latest}`],
            ]}
          />
          <Pill tone={stale ? "warning" : "success"}>
            {stale
              ? "Snapshot stale / unavailable"
              : "Snapshot within freshness policy"}
          </Pill>
          <p className="notice">
            {refundDemo ? "The hosted worker is configured to leave this demo service unsettled so that its refund path can be demonstrated. A provider heartbeat on other services is not proof progress for this query." : <>
              Provider worker: {presence.isPending ? "Checking…" : presence.error ? "Status unavailable" : presence.data?.online ? "Recently active" : "No recent heartbeat"}.
              {presence.data?.lastSeen ? ` Last reported ${new Date(presence.data.lastSeen).toLocaleString()}.` : ""}
              {" "}A heartbeat does not guarantee a proof; unresolved jobs become refundable after their deadline.
            </>}
          </p>
          <p className="notice">
            {refundDemo ? "No proof is scheduled for this demo. The full escrow is refundable after expiry through a separate on-chain refund action." : "YES and NO both settle payment. If no valid proof settles before expiry, the full escrow is refundable."}
          </p>
          <TransactionAction
            label="Review & purchase"
            method="create_direct_job"
            scope={`service:${id}`}
            disabled={!s.active || stale || !chosen}
            description={`Service #${id}, threshold ${chosen}, snapshot v${s.latest}. Escrow ${money(s.terms.price)} test USDC. ${refundDemo ? "This is an explicit timeout demonstration: no provider proof is scheduled; claim the full escrow after the on-chain deadline with a separate refund transaction." : "98% goes to the provider and 2% to the protocol only after valid proof. The answer and settlement are public."}`}
            args={async () => {
              const { BlindSignalClient } =
                await import("../../../packages/sdk/src/index");
              const c = new BlindSignalClient(manifest);
              const fresh = await c.quote(BigInt(id), BigInt(chosen));
              if (
                fresh.price !== BigInt(s.terms.price) ||
                fresh.snapshot_version !== BigInt(s.latest)
              )
                throw new Error(
                  "Terms changed. Refresh this page and review the new price and snapshot.",
                );
              const w = await import("@stellar/freighter-api");
              const a = await w.getAddress();
              if (a.error || !a.address)
                throw new Error("Reconnect your Testnet wallet to continue.");
              const walletStatus = await api<{
                exists: boolean;
                hasTrustline: boolean;
                usdcBalance: string;
              }>(`/v1/wallets/${a.address}/status`);
              if (!walletStatus.exists)
                throw new Error("Your Testnet account needs XLM before it can buy a query. Set up your wallet in onboarding.");
              if (!walletStatus.hasTrustline)
                throw new Error("Add the official Circle Testnet USDC trustline in wallet onboarding before buying a query.");
              if (usdcAtomic(walletStatus.usdcBalance) < fresh.price)
                throw new Error(`Insufficient official Testnet USDC: ${walletStatus.usdcBalance} available; ${money(fresh.price)} required. Fund your wallet and refresh its balance in onboarding.`);
              const { expiresAt, fee, payout, asOfLedger, ...terms } = fresh;
              return { buyer: a.address, quote: terms };
            }}
            onSuccess={(result) => {
              if (result != null) router.push(`/jobs/${String(result)}`);
              else router.push("/jobs");
            }}
          />
          <p style={{ fontSize: 10, marginTop: 12 }}>
            Stellar Testnet only. Test assets have no monetary value.
          </p>
          <Link href="/onboarding" className="text-link">
            Need test tokens? Set up your wallet →
          </Link>
        </Panel>
      </div>
      <IndexStatus data={q.data} />
    </>
  );
}
