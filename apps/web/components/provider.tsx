"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Download, Upload, RefreshCw } from "lucide-react";
import {
  api,
  ApiError,
  useApi,
  type Envelope,
  type Service,
  type Job,
  money,
  short,
  time,
  explorer,
  download,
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
  Stat,
} from "./ui";
import { TransactionAction, useWallet, WalletGate } from "./session";
import { JobsTable } from "./jobs";
import { canonicalJson, parseMoney } from "../../../packages/schemas/src/index";
import manifest from "../../../deployments/testnet.json";
const bytes = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (x) => parseInt(x, 16));
const hash = async (s: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
export function ProviderNav() {
  return (
    <nav className="tabs" aria-label="Provider navigation">
      <Link href="/provider">Overview</Link>
      <Link href="/provider/inbox">Proof inbox</Link>
      <Link href="/provider/earnings">Earnings</Link>
      <Link href="/provider/services/new">New service</Link>
    </nav>
  );
}
export function ProviderStudio({ earnings = false }: { earnings?: boolean }) {
  return (
    <>
      <PageTitle
        eyebrow="Provider workspace"
        title={earnings ? "Earnings" : "Provider studio"}
        description={
          earnings
            ? "Confirmed payouts from valid proof settlements. Test assets have no monetary value."
            : "Monetize permitted computations. Keep your source records and blinding salt on your own device."
        }
        action={
          <Link className="button" href="/provider/services/new">
            Publish service <ArrowUpRight size={16} />
          </Link>
        }
      />
      <ProviderNav />
      <WalletGate auth>
        <ProviderOverview earnings={earnings} />
      </WalletGate>
    </>
  );
}
function ProviderOverview({ earnings }: { earnings: boolean }) {
  const w = useWallet(),
    [serviceFilter, setServiceFilter] = useState(""),
    [period, setPeriod] = useState("all"),
    totals = useApi<Envelope<{
      active_services: string;
      pending_jobs: string;
      settled_jobs: string;
      gross_settled_atomic: string;
      net_earned_atomic: string;
      payoutDays: { day: string; payout_atomic: string }[];
    }>>(`/v1/providers/${w.address}/stats`, 15000),
    services = useApi<Envelope<Service[]>>(
      `/v1/services?provider=${w.address}&limit=100`,
      15000,
    ),
    jobs = useApi<Envelope<Job[]>>(
      `/v1/jobs?provider=${w.address}&limit=100`,
      10000,
    ),
    registration = useApi<Envelope<{ active: boolean; metadata: ProviderProfile | null }>>(
      `/v1/providers/${w.address}`,
    ),
    earningsData = useApi<Envelope<{
      pending_jobs: string;
      settled_jobs: string;
      refunded_jobs: string;
      gross_settled_atomic: string;
      protocol_fee_atomic: string;
      net_earned_atomic: string;
      serviceId: string | null;
      window: string;
      payoutDays: { day: string; payout_atomic: string }[];
      recentSettlements: Job[];
      historyLimit: number;
      chartDayLimit: number;
    }>>(
      earnings
        ? `/v1/providers/${w.address}/earnings?${new URLSearchParams({window:period,...(serviceFilter?{serviceId:serviceFilter}:{})})}`
        : null,
      15000,
    );
  const unregistered =
    registration.error instanceof ApiError &&
    registration.error.status === 404 &&
    registration.error.code === "CHAIN_READ_FAILED";
  return (
    <>
      {!earnings && (unregistered || registration.data) && (
        <ProviderProfileEditor
          key={w.address}
          registered={!unregistered}
          active={registration.data?.data.active ?? true}
          metadata={registration.data?.data.metadata ?? null}
          onSuccess={() => void registration.refetch()}
        />
      )}
      {registration.error && !unregistered && (
        <ErrorBox error={registration.error} retry={() => void registration.refetch()} />
      )}
      <div className="stats" style={{ marginTop: 24 }}>
        {earnings ? <>
          <Stat label="Gross settled" value={earningsData.data ? money(earningsData.data.data.gross_settled_atomic) : "—"} detail="Confirmed test USDC · selected view" />
          <Stat label="Protocol fees" value={earningsData.data ? money(earningsData.data.data.protocol_fee_atomic) : "—"} detail="Paid from settled escrow" />
          <Stat label="Net earned" value={earningsData.data ? money(earningsData.data.data.net_earned_atomic) : "—"} detail="Credited to provider wallet" />
          <Stat label="Settled / refunded" value={earningsData.data ? `${earningsData.data.data.settled_jobs} / ${earningsData.data.data.refunded_jobs}` : "—"} detail="Refunds return to original funder" />
        </> : <>
        <Stat
          label="Active services"
          value={totals.data?.data.active_services ?? "—"}
          detail="All indexed registered services"
        />
        <Stat
          label="Pending queries"
          value={totals.data?.data.pending_jobs ?? "—"}
          detail="Confirmed funded obligations"
        />
        <Stat
          label="Gross settled"
          value={totals.data ? money(totals.data.data.gross_settled_atomic) : "—"}
          detail="Test USDC · all indexed settlements"
        />
        <Stat
          label="Net earned"
          value={totals.data ? money(totals.data.data.net_earned_atomic) : "—"}
          detail="Test USDC · all indexed settlements"
        />
        </>}
      </div>
      {!earnings && totals.error && <ErrorBox error={totals.error} retry={() => void totals.refetch()} />}
      {earnings ? (
        <Panel title="Confirmed settlement history">
          <div className="form-grid" style={{ marginBottom: 20 }}>
            <Field label="Service">
              <select aria-label="Service" value={serviceFilter} onChange={(event) => setServiceFilter(event.target.value)}>
                <option value="">All services</option>
                {services.data?.data.map((service) => <option key={service.id} value={service.id}>{service.metadata?.title ?? `Service #${service.id}`} · #{service.id}</option>)}
              </select>
            </Field>
            <Field label="Creation period">
              <select value={period} onChange={(event) => setPeriod(event.target.value)}>
                <option value="all">All time</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="90d">Last 90 days</option>
              </select>
            </Field>
          </div>
          {services.error && <ErrorBox error={services.error} retry={() => void services.refetch()} />}
          {earningsData.isPending ? (
            <Skeleton />
          ) : earningsData.error ? (
            <ErrorBox error={earningsData.error} retry={() => void earningsData.refetch()} />
          ) : earningsData.data && BigInt(earningsData.data.data.settled_jobs) > 0n ? (
            <>
              <EarningsChart days={earningsData.data.data.payoutDays} />
              <JobsTable jobs={earningsData.data.data.recentSettlements} />
              <p className="index-status">
                Totals include every indexed job in this view. Chart shows the latest {earningsData.data.data.chartDayLimit} days with settlements; history shows up to {earningsData.data.data.historyLimit} recent settlements. Days use the job creation date in UTC. Net earnings use immutable payout amounts.
              </p>
            </>
          ) : (
            <Empty title="No settlements in this view">
              Change the service or period. Refunds in the selected view are counted above, but do not create provider earnings.
            </Empty>
          )}
        </Panel>
      ) : (
        <div className="stack">
          <Panel title="Your services">
            {services.isPending ? (
              <Skeleton />
            ) : services.error ? (
              <ErrorBox
                error={services.error}
                retry={() => void services.refetch()}
              />
            ) : services.data?.data.length ? (
              <div className="table-wrap" role="region" aria-label="Your services table" tabIndex={0}>
                <table>
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Status</th>
                      <th>Snapshot</th>
                      <th>Price</th>
                      <th>Manage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {services.data.data.map((s) => (
                      <tr key={s.id}>
                        <td>{s.metadata?.title ?? `Service #${s.id}`}</td>
                        <td>
                          <Pill tone={s.active ? "success" : "neutral"}>
                            {s.active ? "Active" : "Inactive"}
                          </Pill>
                        </td>
                        <td>v{s.latest}</td>
                        <td>{money(s.terms.price)} USDC</td>
                        <td>
                          <Link href={`/provider/services/${s.id}`}>
                            Manage ↗
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty
                title="Publish your first signal"
                href="/provider/services/new"
                label="Create service"
              >
                Define an exact scope and approved threshold tiers, then
                register a private snapshot commitment.
              </Empty>
            )}
          </Panel>
          <Panel title="Private proving runs locally">
            <p>
              Use the provider worker with your encrypted snapshot backup.
              Private values, salts, and witness inputs are never sent to the
              public API.
            </p>
            <pre className="code" style={{ marginTop: 16 }}>
              pnpm provider:run --watch
            </pre>
            <Link href="/docs/provider" className="text-link">
              Local provider setup & recovery →
            </Link>
          </Panel>
        </div>
      )}
      <IndexStatus data={earnings ? earningsData.data : jobs.data} />
    </>
  );
}
function EarningsChart({ days }: { days: { day: string; payout_atomic: string }[] }) {
  const max = days.reduce((m, row) => BigInt(row.payout_atomic) > m ? BigInt(row.payout_atomic) : m, 1n);
  return (
    <>
      <div
        className="chart"
        role="region"
        aria-label="Confirmed net payouts grouped by query creation day"
        tabIndex={0}
      >
        {days.map(({day, payout_atomic}) => (
          <div className="chart-col" key={day}>
            <small>{money(payout_atomic)}</small>
            <div
              className="chart-bar"
              style={{ height: `${Number((BigInt(payout_atomic) * 100n) / max)}%` }}
            />
            <small>{day.slice(5)}</small>
          </div>
        ))}
      </div>
      <p className="index-status">
        Net test USDC by query creation day · confirmed settlements only
      </p>
    </>
  );
}
export function NewService() {
  return (
    <>
      <PageTitle
        eyebrow="Provider studio"
        title="Publish a new service"
        description="A precise scope, fixed threshold tiers, and a transparent price. No raw data is uploaded."
      />
      <ProviderNav />
      <WalletGate auth>
        <ServiceForm />
      </WalletGate>
    </>
  );
}
function ServiceForm() {
  type ServiceField = "scopeName" | "slots" | "title" | "description" | "tiers" | "price" | "timeout" | "maxAge";
  const w = useWallet(),
    router = useRouter(),
    [step, setStep] = useState(1),
    [template, setTemplate] = useState("1"),
    [scopeName, setScopeName] = useState(""),
    [slots, setSlots] = useState(
      Array.from({ length: 16 }, (_, i) => `slot-${i}`).join("\n"),
    ),
    [title, setTitle] = useState(""),
    [description, setDescription] = useState(""),
    [tiers, setTiers] = useState("100, 500, 1000"),
    [price, setPrice] = useState("0.50"),
    [timeout, setTimeoutValue] = useState("600"),
    [maxAge, setMaxAge] = useState("86400"),
    [fieldErrors, setFieldErrors] = useState<Partial<Record<ServiceField, string>>>({}),
    [error, setError] = useState<unknown>(null);
  function clearField(field: ServiceField) {
    setFieldErrors(previous => ({ ...previous, [field]: undefined }));
  }
  function invalid(field: ServiceField, message: string): never {
    setFieldErrors(previous => ({ ...previous, [field]: message }));
    throw new Error(message);
  }
  function validateScope() {
    const names = slots.split("\n").map((s) => s.trim());
    if (
      names.length !== 16 ||
      new Set(names).size !== 16 ||
      names.some((s) => !s || s.length > 64)
    )
      invalid("slots", "Use exactly 16 unique slot labels, one per line.");
    if (names.some(name => /[<>]/.test(name)))
      invalid("slots", "Slot labels cannot contain HTML markup characters.");
    if (!scopeName.trim())
      invalid("scopeName", "Enter an explicit SKU or revenue period.");
    if (/[<>]/.test(scopeName))
      invalid("scopeName", "The SKU or revenue period cannot contain HTML markup characters.");
    return names;
  }
  function validatePolicy() {
    const thresholds = tiers.split(",").map((s) => {
      if (!/^[1-9][0-9]*$/.test(s.trim()))
        invalid("tiers", "Thresholds must be positive integer values.");
      return BigInt(s.trim());
    });
    if (
      !thresholds.length ||
      thresholds.length > 8 ||
      thresholds.some(
        (t, i) => t > 68719476720n || (i > 0 && t <= thresholds[i - 1]),
      )
    )
      invalid("tiers",
        "Use 1–8 strictly increasing threshold tiers within the 16-slot bound.",
      );
    if (!/^\d+$/.test(timeout) || BigInt(timeout) < 30n || BigInt(timeout) > 86400n)
      invalid("timeout", "Proof timeout must be 30–86400 seconds.");
    if (!/^\d+$/.test(maxAge) || BigInt(maxAge) < BigInt(timeout) || BigInt(maxAge) > 2592000n)
      invalid("maxAge", "Maximum snapshot age must cover the proof timeout and be at most 30 days.");
    if (title.trim().length < 3)
      invalid("title", "Enter a title with at least three characters.");
    if (/[<>]/.test(title))
      invalid("title", "The title cannot contain HTML markup characters.");
    if (/[<>]/.test(description))
      invalid("description", "The description cannot contain HTML markup characters.");
    let priceAtomic: bigint;
    try {
      priceAtomic = parseMoney(price);
    } catch {
      invalid("price", "Enter a positive test USDC price with at most seven decimal places.");
    }
    return { thresholds, priceAtomic };
  }
  async function createArgs() {
    const names = validateScope();
    const { thresholds, priceAtomic } = validatePolicy();
    const scope = {
      version: 1,
      template: Number(template),
      unit: template === "1" ? "units" : "USD cents",
      ...(template === "1"
        ? { sku: scopeName.trim() }
        : { period: scopeName.trim() }),
      slots: names,
    };
    const scopeHash = await hash(
      `BlindSignal/scope/v1\n${canonicalJson(scope)}`,
    );
    const metadata = {
      title: title.trim(),
      description,
      scope,
      scopeHash,
      provenance: "PROVIDER_SELF_ATTESTED_SYNTHETIC",
    };
    const saved = await api<{ hash: string }>("/v1/metadata", {
      method: "POST",
      headers: { "x-csrf-token": w.csrf },
      body: JSON.stringify(metadata),
    });
    if (saved.hash !== (await hash(canonicalJson(metadata))))
      throw new Error("Metadata hash mismatch");
    return {
      provider: w.address,
      params: {
        template_id: Number(template),
        scope_hash: bytes(scopeHash),
        metadata_hash: bytes(saved.hash),
        thresholds,
        price: priceAtomic,
        timeout: BigInt(timeout),
        max_age: BigInt(maxAge),
      },
    };
  }
  return (
    <div className="split">
      <Panel
        title={`Step ${step} of 3 · ${step === 1 ? "Template & scope" : step === 2 ? "Policy & public metadata" : "Review immutable terms"}`}
      >
        <div className="stack">
          {step === 1 ? (
            <>
              <Field label="Query template">
                <select
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                >
                  <option value="1">Inventory threshold · whole units</option>
                  <option value="2">Revenue threshold · USD cents</option>
                </select>
              </Field>
              <Field label={template === "1" ? "Exact SKU" : "Revenue period"} error={fieldErrors.scopeName}>
                <input
                  maxLength={80}
                  value={scopeName}
                  aria-invalid={!!fieldErrors.scopeName}
                  onChange={(e) => { setScopeName(e.target.value); clearField("scopeName"); }}
                  placeholder={
                    template === "1" ? "BS-SENSOR-01" : "2026-12 synthetic"
                  }
                />
              </Field>
              <Field
                label="16 fixed slot labels"
                hint="One public label per line. Keep the ordering stable; quantities remain private."
                error={fieldErrors.slots}
              >
                <textarea
                  rows={8}
                  value={slots}
                  aria-invalid={!!fieldErrors.slots}
                  onChange={(e) => { setSlots(e.target.value); clearField("slots"); }}
                />
              </Field>
            </>
          ) : step === 2 ? (
            <>
              <Field label="Public service title" error={fieldErrors.title}>
                <input
                  maxLength={100}
                  value={title}
                  aria-invalid={!!fieldErrors.title}
                  onChange={(e) => { setTitle(e.target.value); clearField("title"); }}
                />
              </Field>
              <Field label="Description" error={fieldErrors.description}>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={description}
                  aria-invalid={!!fieldErrors.description}
                  onChange={(e) => { setDescription(e.target.value); clearField("description"); }}
                />
              </Field>
              <Field
                label="Approved thresholds"
                hint="Comma-separated positive integers, strictly increasing; maximum eight."
                error={fieldErrors.tiers}
              >
                <input
                  value={tiers}
                  aria-invalid={!!fieldErrors.tiers}
                  onChange={(e) => { setTiers(e.target.value); clearField("tiers"); }}
                />
              </Field>
              <div className="form-grid">
                <Field label="Price (test USDC)" error={fieldErrors.price}>
                  <input
                    value={price}
                    aria-invalid={!!fieldErrors.price}
                    onChange={(e) => { setPrice(e.target.value); clearField("price"); }}
                  />
                </Field>
                <Field label="Proof timeout (seconds)" error={fieldErrors.timeout}>
                  <input
                    value={timeout}
                    aria-invalid={!!fieldErrors.timeout}
                    onChange={(e) => { setTimeoutValue(e.target.value); clearField("timeout"); }}
                  />
                </Field>
                <Field label="Maximum snapshot age (seconds)" error={fieldErrors.maxAge}>
                  <input
                    value={maxAge}
                    aria-invalid={!!fieldErrors.maxAge}
                    onChange={(e) => { setMaxAge(e.target.value); clearField("maxAge"); }}
                  />
                </Field>
              </div>
            </>
          ) : (
            <>
              <Details
                rows={[
                  ["Title", title],
                  ["Template", template === "1" ? "Inventory" : "Revenue"],
                  ["Scope", scopeName],
                  ["Thresholds", tiers],
                  ["Price", `${price} test USDC`],
                  ["Proof timeout", `${timeout} seconds`],
                  ["Snapshot age", `${maxAge} seconds`],
                  ["Provenance", "Provider self-attested synthetic"],
                ]}
              />
              <TransactionAction
                label="Publish service"
                method="create_service"
                args={createArgs}
                description="Scope, template, threshold policy, and deadlines are immutable. Price changes affect future jobs only. The service needs a registered snapshot before purchase."
                onSuccess={(id) =>
                  router.push(
                    id != null
                      ? `/provider/services/${String(id)}`
                      : "/provider",
                  )
                }
              />
            </>
          )}
          {!!error && <ErrorBox error={error} />}
          <div className="form-actions">
            {step > 1 && (
              <Button className="secondary" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            {step < 3 && (
              <Button
                onClick={() => {
                  setError(null);
                  setFieldErrors({});
                  try {
                    validateScope();
                    if (step === 2) validatePolicy();
                    setStep(step + 1);
                  } catch (cause) {
                    setError(cause);
                  }
                }}
              >
                Continue
              </Button>
            )}
          </div>
        </div>
      </Panel>
      <Panel title="Designed for precise claims">
        <p>
          Each proof binds all sixteen unsigned 32-bit values, a high-entropy
          secret salt, the scope, snapshot version, and job context.
        </p>
        <p className="notice">
          Use synthetic data only on this public Testnet demo. A proof
          establishes computation, not truth or completeness of the source
          records.
        </p>
        <Link href="/docs/privacy" className="text-link">
          Understand public disclosure →
        </Link>
      </Panel>
    </div>
  );
}
export function ManageService({ id }: { id: string }) {
  return (
    <>
      <PageTitle
        eyebrow="Provider studio"
        title={`Manage service #${id}`}
        description="Publish new snapshot versions without changing existing funded jobs."
      />
      <ProviderNav />
      <WalletGate auth>
        <ServiceControls key={id} id={id} />
      </WalletGate>
    </>
  );
}
type LocalSnapshot = {
  service_id: string;
  values: string[];
  salt: string;
  scope_tag: string;
  snapshot_version: string;
  template_id: string;
  root: string;
};
function ServiceControls({ id }: { id: string }) {
  const w = useWallet(),
    q = useApi<Envelope<Service>>(`/v1/services/${id}`, 15000),
    [price, setPrice] = useState(""),
    [snapshot, setSnapshot] = useState<LocalSnapshot | null>(null),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false),
    [encrypting, setEncrypting] = useState(false),
    [backup, setBackup] = useState(false),
    [password, setPassword] = useState("");
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  async function importFile(file: File) {
    setError(null);
    setSnapshot(null);
    setBackup(false);
    if (file.size > 16384) {
      setError(new Error("Snapshot input is limited to 16 KB."));
      return;
    }
    setBusy(true);
    try {
      const data = JSON.parse(await file.text());
      if (
        !Array.isArray(data) ||
        data.length !== 16 ||
        data.some((v) => typeof v !== "string")
      )
        throw new Error("Import a JSON array of exactly 16 integer strings.");
      worker.current?.terminate();
      const next = new Worker(
        new URL("../lib/snapshot.worker.ts", import.meta.url),
        { type: "module" },
      );
      worker.current = next;
      next.onmessage = (e) => {
        setBusy(false);
        if (e.data.ok) setSnapshot({ ...e.data.snapshot, service_id: id });
        else setError(new Error(e.data.error));
        next.terminate();
      };
      next.onerror = () => {
        setBusy(false);
        setError(
          new Error(
            "Local worker could not initialize. No private values were uploaded.",
          ),
        );
        next.terminate();
      };
      next.postMessage({
        values: data,
        scope: BigInt("0x" + q.data!.data.scope_tag.$bytes).toString(),
        version: String(BigInt(q.data!.data.latest) + 1n),
        template: String(q.data!.data.terms.template_id),
      });
    } catch (e) {
      setBusy(false);
      setError(
        new Error(
          "Invalid local file. Use a JSON array of 16 canonical unsigned integer strings.",
        ),
      );
    }
  }
  async function exportBackup() {
    if (!snapshot || encrypting) return;
    if (password.length < 12) {
      setError(
        new Error(
          "Use a backup passphrase of at least 12 characters. Keep it separate from the encrypted file.",
        ),
      );
      return;
    }
    setError(null);
    setEncrypting(true);
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16)),
        iv = crypto.getRandomValues(new Uint8Array(12));
      const material = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(password),
        "PBKDF2",
        false,
        ["deriveKey"],
      );
      const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt"],
      );
      const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        new TextEncoder().encode(JSON.stringify(snapshot)),
      );
      const hex = (b: Uint8Array) =>
        Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
      download(
        `blindsignal-snapshot-${id}-v${snapshot.snapshot_version}.encrypted.json`,
        {
          schema: 1,
          deploymentId: manifest.deploymentId,
          serviceId: id,
          kdf: "PBKDF2-SHA256",
          iterations: 600000,
          salt: hex(salt),
          iv: hex(iv),
          ciphertext: hex(new Uint8Array(ciphertext)),
        },
      );
      setBackup(true);
      w.notify("Encrypted snapshot backup downloaded");
    } catch {
      setError(new Error("Local backup encryption failed. Check browser support and retry. Private values were not uploaded."));
    } finally {
      setEncrypting(false);
    }
  }
  if (q.isPending) return <Skeleton />;
  if (q.error || !q.data)
    return <ErrorBox error={q.error} retry={() => void q.refetch()} />;
  const s = q.data.data;
  if (s.provider !== w.address)
    return (
      <Empty title="Provider wallet required">
        Connect the registered provider wallet to manage this service.
      </Empty>
    );
  const snapshotMatches =
    snapshot?.service_id === id &&
    snapshot.scope_tag === BigInt("0x" + s.scope_tag.$bytes).toString() &&
    snapshot.template_id === String(s.terms.template_id) &&
    snapshot.snapshot_version === String(BigInt(s.latest) + 1n);
  let priceError: string | undefined;
  if (price) {
    try { parseMoney(price); }
    catch { priceError = "Enter a positive test USDC price with at most seven decimal places."; }
  }
  return (
    <div className="split">
      <div className="stack">
        <Panel title="Local-only snapshot import">
          <Pill tone="proof">PRIVATE MATERIAL NEVER UPLOADED</Pill>
          <p style={{ margin: "16px 0" }}>
            Import a JSON array of 16 synthetic unsigned integer strings. The
            commitment is computed in a local Web Worker with a fresh random
            salt. Values and exact total are not displayed.
          </p>
          <Field label="Local dataset JSON">
            <input
              type="file"
              accept="application/json,.json"
              disabled={busy || encrypting}
              onChange={(e) => {
                if (e.target.files?.[0]) void importFile(e.target.files[0]);
              }}
            />
          </Field>
          {busy && <p className="notice">Computing commitment locally…</p>}
          {!!error && <ErrorBox error={error} />}
          <p style={{ fontSize: 11, marginTop: 14 }}>
            Private material stays in memory until this page is closed. Export
            an encrypted backup before publishing.
          </p>
          {snapshot && (
            <div className="stack" style={{ marginTop: 20 }}>
              {!snapshotMatches && (
                <p className="notice danger">
                  This local commitment no longer matches the service and next snapshot version. Import the exact dataset again before publishing.
                </p>
              )}
              <Details
                rows={[
                  ["Bounded slots", "16 validated uint32 values"],
                  ["Next version", snapshot.snapshot_version],
                  [
                    "Public commitment",
                    <span className="mono">
                      {short(
                        BigInt(snapshot.root).toString(16).padStart(64, "0"),
                      )}
                      <CopyButton
                        value={BigInt(snapshot.root)
                          .toString(16)
                          .padStart(64, "0")}
                      />
                    </span>,
                  ],
                ]}
              />
              <Field
                label="Local backup passphrase"
                hint="Used only by your browser to encrypt the backup; never sent to the API."
              >
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <Button className="secondary" busy={encrypting} onClick={() => void exportBackup()}>
                <Download size={16} />
                Download encrypted backup
              </Button>
              <TransactionAction
                key={`${id}:${s.latest}:${s.scope_tag.$bytes}`}
                label="Publish snapshot commitment"
                method="publish_snapshot"
                scope={`service:${id}`}
                disabled={!backup || encrypting || !snapshotMatches}
                args={async () => {
                  if (!snapshotMatches) throw new Error("SNAPSHOT_CONTEXT_CHANGED");
                  const { BlindSignalClient } =
                    await import("../../../packages/sdk/src/index");
                  const now = await new BlindSignalClient(manifest).ledger();
                  return {
                    id: BigInt(id),
                    params: {
                      version: BigInt(snapshot.snapshot_version),
                      root: bytes(
                        BigInt(snapshot.root).toString(16).padStart(64, "0"),
                      ),
                      observed_at: now.timestamp,
                      provenance_hash: bytes(
                        await hash("PROVIDER_SELF_ATTESTED_SYNTHETIC"),
                      ),
                    },
                  };
                }}
                description="Only the commitment, version, observation timestamp, and provenance hash are sent on-chain. Preserve your encrypted private backup to prove funded jobs."
                onSuccess={() => {
                  setSnapshot(null);
                  setPassword("");
                  void q.refetch();
                }}
              />
            </div>
          )}
        </Panel>
        <Panel title="Proving & recovery">
          <p>
            Run the local provider worker with the snapshot backup for each
            funded job version. Never replace or discard an older snapshot while
            jobs reference it.
          </p>
          <Link className="text-link" href="/provider/inbox">
            View proof inbox →
          </Link>
          <Link
            className="text-link"
            style={{ marginLeft: 20 }}
            href="/docs/provider"
          >
            Worker instructions →
          </Link>
        </Panel>
      </div>
      <div className="stack">
        <Panel title="Future query price">
          <Details
            rows={[
              ["Current price", `${money(s.terms.price)} test USDC`],
              ["Registered snapshot", `v${s.latest}`],
            ]}
          />
          <Field label="New price (test USDC)" hint="Applies only to future queries. Enter up to seven decimal places." error={priceError}>
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              inputMode="decimal"
              aria-invalid={!!priceError}
            />
          </Field>
          <div style={{ marginTop: 18 }}>
            <TransactionAction
              label="Update future price"
              method="update_service_price"
                scope={`service:${id}`}
              disabled={!price || !!priceError}
              args={() => ({ id: BigInt(id), price: parseMoney(price) })}
              description="This price applies only to newly funded jobs. Existing quotes must be reviewed again; funded jobs retain their original price."
              onSuccess={() => void q.refetch()}
            />
          </div>
        </Panel>
        <Panel title="Availability">
          <p style={{ marginBottom: 18 }}>
            Deactivation prevents new purchases. Existing jobs remain valid and
            can settle or refund.
          </p>
          <TransactionAction
            label={s.active ? "Deactivate service" : "Reactivate service"}
            method="set_service_active"
            scope={`service:${id}`}
            args={() => ({ id: BigInt(id), active: !s.active })}
            danger={s.active}
            description="Change availability for future purchases without deleting historical snapshots or funded obligations."
            onSuccess={() => void q.refetch()}
          />
        </Panel>
      </div>
    </div>
  );
}
export function ProviderInbox() {
  return (
    <>
      <ProviderNav />
      <WalletGate auth>
        <ProviderOpenJobs />
      </WalletGate>
    </>
  );
}
type ProviderInboxItem = {
  job: Job;
  report: {
    source: "PROVIDER_REPORTED";
    stage: string | null;
    txHash: string | null;
    updatedAt: string | null;
    fresh: boolean;
  };
};
function ProviderOpenJobs() {
  const w = useWallet(),
    [cursor, setCursor] = useState(0),
    q = useApi<Envelope<ProviderInboxItem[]>>(
      `/v1/providers/${w.address}/inbox?limit=24&cursor=${cursor}`,
      10000,
    );
  return <>
    <PageTitle
      eyebrow="Provider workspace · authenticated"
      title="Proof inbox"
      description="Funded obligations for this provider wallet. Each job fixes its snapshot, threshold, price and deadline. Private proving runs on your device."
      action={<Link className="button secondary" href="/docs/provider">Local worker guide <ArrowUpRight size={16} /></Link>}
    />
    {q.isPending ? <Skeleton /> : q.error ? <ErrorBox error={q.error} retry={() => void q.refetch()} /> : q.data?.data.length ? (
      <div className="grid two">
        {q.data.data.map(({job,report})=>{
          const expiredEstimate=Number(job.terms.expires_at)*1000<=Date.now();
          const reportedStage=report.stage?.replaceAll("_"," ").toLowerCase();
          return <Panel key={job.terms.id} title={`Query #${job.terms.id}`}>
            <p style={{marginBottom:16}}><Pill tone="warning">Funded · proof required</Pill></p>
            <Details rows={[
              ["Service", <Link key="service" href={`/provider/services/${job.terms.service_id}`}>#{job.terms.service_id} ↗</Link>],
              ["Question", `${job.terms.template_id===1?"Inventory":"Revenue"} ≥ ${job.terms.threshold}`],
              ["Snapshot", `v${job.terms.snapshot.data.version}`],
              ["Provider payout", `${money(job.terms.payout)} test USDC`],
              ["Proof deadline", time(job.terms.expires_at)],
            ]}/>
            <p className="index-status">
              {report.stage ? `${report.fresh?"Provider reports":"Last provider report"}: ${reportedStage}. This does not confirm settlement.` : "No provider proof report is available. On-chain job state remains authoritative."}
            </p>
            {report.txHash && <a className="text-link" href={explorer(report.txHash)} target="_blank" rel="noreferrer">Inspect reported transaction ↗</a>}
            {expiredEstimate && <p className="notice">The browser clock suggests this deadline has passed. Open the job for the authoritative ledger state and refund path.</p>}
            <Link className="button" style={{marginTop:18}} href={`/jobs/${job.terms.id}`}>
              {expiredEstimate?"Review job state":"Open job & prove locally"} <ArrowUpRight size={16}/>
            </Link>
          </Panel>;
        })}
      </div>
    ) : <Empty title="No funded provider jobs" href="/provider" label="View services">
      New funded jobs appear here after the index confirms them. Settled and refunded jobs remain available in the public query history.
    </Empty>}
    <IndexStatus data={q.data} />
    <div className="form-actions">
      {cursor>0 && <Button className="secondary" onClick={()=>setCursor(Math.max(0,cursor-24))}>Previous</Button>}
      {q.data?.nextCursor!=null && <Button className="secondary" onClick={()=>setCursor(q.data!.nextCursor!)}>Next</Button>}
    </div>
  </>;
}
type ProviderProfile = { kind: "provider"; title: string; description: string };
function ProviderProfileEditor({ registered, active, metadata, onSuccess }: {
  registered: boolean; active: boolean; metadata: ProviderProfile | null; onSuccess: () => void;
}) {
  const w = useWallet();
  const [title, setTitle] = useState(metadata?.title ?? "");
  const [description, setDescription] = useState(metadata?.description ?? "");
  const [edited, setEdited] = useState(false);
  useEffect(() => {
    if (!edited) { setTitle(metadata?.title ?? ""); setDescription(metadata?.description ?? ""); }
  }, [metadata, edited]);
  const titleError = title.trim().length < 3 ? "Enter at least three characters." : /[<>]/.test(title) ? "HTML markup is not allowed." : "";
  const descriptionError = !description.trim() ? "Describe your public provider profile." : /[<>]/.test(description) ? "HTML markup is not allowed." : "";
  return <Panel title={registered ? "Public provider profile" : "Register your provider identity"}>
    <p>Your name and description will be public. Registration is self-attestation, not independent verification. Saving a new version requires your wallet signature.</p>
    <Field label="Provider name" error={edited ? titleError : undefined}>
      <input value={title} maxLength={100} aria-invalid={edited && !!titleError} onChange={e => {setEdited(true);setTitle(e.target.value);}} />
    </Field>
    <Field label="Provider description" error={edited ? descriptionError : undefined}>
      <textarea value={description} maxLength={2000} aria-invalid={edited && !!descriptionError} onChange={e => {setEdited(true);setDescription(e.target.value);}} />
    </Field>
    <TransactionAction label={registered ? "Update provider profile" : "Register provider"}
      method={registered ? "update_provider" : "register_provider"}
      disabled={!!titleError || !!descriptionError}
      args={async () => {
        if (registered) {
          const current = await api<Envelope<{active:boolean}>>(`/v1/providers/${w.address}`);
          if (current.data.active !== active) throw new Error("Provider availability changed. Reload before updating your profile.");
        }
        const body={title:title.trim(),description:description.trim()};
        const saved=await api<{hash:string;canonical:string}>("/v1/provider-metadata",{method:"POST",headers:{"x-csrf-token":w.csrf},body:JSON.stringify(body)});
        const expected=canonicalJson({...body,kind:"provider",version:1,address:w.address,provenance:"PROVIDER_SELF_ATTESTED"});
        if(saved.canonical!==expected || saved.hash!==await hash(expected))throw new Error("Metadata hash mismatch");
        return {provider:w.address,metadata_hash:bytes(saved.hash),...(registered?{active}:{})};
      }}
      description="Publish the reviewed public provider profile hash on Stellar Testnet. Your existing provider availability is preserved. Test assets have no monetary value."
      onSuccess={onSuccess}
    />
  </Panel>;
}
export function ProviderDirectory() {
  const [cursor, setCursor] = useState(0);
  const q = useApi<Envelope<{ address: string; active: boolean; serviceCount: string; activeServiceCount: string; metadata: ProviderProfile | null }[]>>(
    `/v1/providers?limit=24&cursor=${cursor}`,
    10000,
  );
  return (
    <>
      <PageTitle
        eyebrow="Public registry"
        title="Data providers"
        action={<Button className="secondary" busy={q.isFetching} onClick={() => void q.refetch()}><RefreshCw size={16} />Refresh providers</Button>}
        description="Registered on-chain identities. Registration is self-attestation, not independent verification of their data."
      />
      {q.isPending ? (
        <Skeleton />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : q.data?.data.length ? (
        <div className="grid two">
          {q.data.data.map((p) => (
            <Panel key={p.address}>
              <Pill tone={p.active ? "success" : "neutral"}>
                {p.active ? "Active provider" : "Inactive provider"}
              </Pill>
              {p.metadata?.kind === "provider" && <h2 style={{ marginTop: 20 }}>{p.metadata.title}</h2>}
              {p.metadata?.kind === "provider" && <p>{p.metadata.description}</p>}
              <h2 className="mono" style={{ margin: "20px 0" }}>
                {short(p.address)}
                <CopyButton value={p.address} />
              </h2>
              <p>
                {p.serviceCount} registered services · {p.activeServiceCount} active
              </p>
              <p>
                Provider self-attested. Inspect each service’s exact scope and
                provenance before buying.
              </p>
              <Link
                className="text-link"
                href={`/marketplace?provider=${p.address}`}
              >
                Browse provider services →
              </Link>
            </Panel>
          ))}
        </div>
      ) : (
        <Empty title="No indexed providers">
          Registered provider identities will appear after indexing.
        </Empty>
      )}
      <IndexStatus data={q.data} />
      <nav className="form-actions" aria-label="Provider pages">
        {cursor > 0 && <Button className="secondary" onClick={() => setCursor(Math.max(0, cursor - 24))}>Previous</Button>}
        {q.data?.nextCursor != null && <Button className="secondary" onClick={() => setCursor(q.data!.nextCursor!)}>Next</Button>}
      </nav>
    </>
  );
}
