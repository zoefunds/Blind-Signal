"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import {
  api,
  useApi,
  type Envelope,
  type Vault,
  type Service,
  type Job,
  money,
  short,
  time,
  explorer,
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
import { AgentObjective, parseMoney } from "../../../packages/schemas/src/index";
import { JobsTable } from "./jobs";
export function Agents() {
  return (
    <>
      <PageTitle
        eyebrow="Constrained autonomy"
        title="Agent control center"
        description="Delegate a narrow budget and policy. Your agent never receives unrestricted control of your wallet."
        action={
          <Link href="/agents/new" className="button">
            Create vault <ArrowUpRight size={16} />
          </Link>
        }
      />
      <WalletGate>
        <VaultList />
      </WalletGate>
    </>
  );
}
function VaultList() {
  const w = useWallet(),
    q = useApi<Envelope<Vault[]>>(
      `/v1/vaults?owner=${w.address}&limit=100`,
      15000,
    );
  return (
    <>
      {q.isPending ? (
        <Skeleton />
      ) : q.error ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : !q.data?.data.length ? (
        <Empty
          title="Your first agent, your rules"
          href="/agents/new"
          label="Create an agent vault"
        >
          Choose approved services, spending caps, and an expiry. Funds remain
          in the on-chain vault until an authorized purchase or owner
          withdrawal.
        </Empty>
      ) : (
        <div className="grid two">
          {q.data.data.map((v) => (
            <Link
              className="panel service-card"
              href={`/agents/${v.id}`}
              key={v.id}
            >
              <div className="card-top">
                <span className="template-icon">
                  <ShieldCheck size={22} />
                </span>
                <Pill
                  tone={
                    v.revoked
                      ? "danger"
                      : Number(v.expires_at) < Date.now() / 1000
                        ? "warning"
                        : "success"
                  }
                >
                  {v.revoked
                    ? "Revoked"
                    : Number(v.expires_at) < Date.now() / 1000
                      ? "Expired"
                      : "Active policy"}
                </Pill>
              </div>
              <h2>Agent vault #{v.id}</h2>
              <p className="mono">{short(v.agent)}</p>
              <Details
                rows={[
                  ["Available", `${money(v.available)} USDC`],
                  ["Pending escrow", `${money(v.pending)} USDC`],
                  [
                    "Lifetime allocated",
                    `${money(v.gross_reserved_ever)} / ${money(v.gross_cap)} USDC`,
                  ],
                  ["Approved services", v.allowed.join(", ")],
                  ["Expiry", time(v.expires_at)],
                ]}
              />
            </Link>
          ))}
        </div>
      )}
      <IndexStatus data={q.data} />
    </>
  );
}
export function NewVault() {
  return (
    <>
      <PageTitle
        eyebrow="New agent policy"
        title="Define the boundaries"
        description="A vault is an explicit on-chain permission. Review every limit before depositing Testnet USDC."
      />
      <WalletGate>
        <VaultForm />
      </WalletGate>
    </>
  );
}
function VaultForm() {
  const w = useWallet(),
    router = useRouter(),
    services = useApi<Envelope<Service[]>>(
      "/v1/services?active=true&limit=100",
    );
  const [agent, setAgent] = useState(""),
    [allowed, setAllowed] = useState<string[]>([]),
    [perJob, setPerJob] = useState("0.50"),
    [cap, setCap] = useState("5.00"),
    [deposit, setDeposit] = useState("2.00"),
    [expiry, setExpiry] = useState(""),
    [review, setReview] = useState(false),
    [error, setError] = useState<unknown>(null);
  async function args() {
    const { Keypair } = await import("@stellar/stellar-sdk");
    Keypair.fromPublicKey(agent);
    if (agent === w.address)
      throw new Error(
        "Use a dedicated agent address, separate from the vault owner.",
      );
    if (!allowed.length || allowed.length > 8)
      throw new Error("Choose between one and eight approved services.");
    const expires = BigInt(Math.floor(Date.parse(expiry) / 1000));
    if (
      expires <= BigInt(Math.floor(Date.now() / 1000)) ||
      expires > BigInt(Math.floor(Date.now() / 1000) + 2592000)
    )
      throw new Error("Choose a future policy expiry within 30 days.");
    const per = parseMoney(perJob),
      gross = parseMoney(cap),
      amount = parseMoney(deposit);
    if (per > gross)
      throw new Error("Per-query limit must not exceed the lifetime cap.");
    return {
      owner: w.address,
      params: {
        agent,
        allowed: allowed.map(BigInt).sort((a, b) => (a < b ? -1 : 1)),
        per_job_max: per,
        gross_cap: gross,
        deposit: amount,
        expires_at: expires,
      },
    };
  }
  return (
    <div className="split">
      <Panel title="Policy configuration">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await args();
              setReview(true);
            } catch (e) {
              setError(e);
            }
          }}
        >
          <div className="stack">
            <Field
              label="Dedicated agent public address"
              hint="Generate this in your local runner. Never paste a secret key or seed phrase."
            >
              <input
                required
                pattern="G[A-Z2-7]{55}"
                placeholder="G…"
                value={agent}
                onChange={(e) => {
                  setAgent(e.target.value);
                  setReview(false);
                }}
              />
            </Field>
            <Field
              label="Approved services"
              hint="This allowlist is enforced by the contract."
            >
              <div>
                {services.isPending ? (
                  <p>Loading registered services…</p>
                ) : services.error ? (
                  <ErrorBox
                    error={services.error}
                    retry={() => void services.refetch()}
                  />
                ) : (
                  services.data?.data.map((s) => (
                    <label className="check-row" key={s.id}>
                      <input
                        type="checkbox"
                        checked={allowed.includes(s.id)}
                        onChange={(e) => {
                          setAllowed(
                            e.target.checked
                              ? [...allowed, s.id]
                              : allowed.filter((i) => i !== s.id),
                          );
                          setReview(false);
                        }}
                      />
                      <span>
                        {s.metadata?.title ?? `Service #${s.id}`}
                        <small style={{ display: "block" }}>
                          {money(s.terms.price)} test USDC per query
                        </small>
                      </span>
                    </label>
                  ))
                )}
              </div>
            </Field>
            <div className="form-grid">
              <Field label="Maximum per query (USDC)">
                <input
                  required
                  inputMode="decimal"
                  value={perJob}
                  onChange={(e) => {
                    setPerJob(e.target.value);
                    setReview(false);
                  }}
                />
              </Field>
              <Field label="Lifetime gross cap (USDC)">
                <input
                  required
                  inputMode="decimal"
                  value={cap}
                  onChange={(e) => {
                    setCap(e.target.value);
                    setReview(false);
                  }}
                />
              </Field>
              <Field label="Initial deposit (USDC)">
                <input
                  required
                  inputMode="decimal"
                  value={deposit}
                  onChange={(e) => {
                    setDeposit(e.target.value);
                    setReview(false);
                  }}
                />
              </Field>
              <Field label="Policy expires (your local time)">
                <input
                  type="datetime-local"
                  required
                  value={expiry}
                  onChange={(e) => {
                    setExpiry(e.target.value);
                    setReview(false);
                  }}
                />
              </Field>
            </div>
            {!!error && <ErrorBox error={error} />}
            <Button type="submit">Review policy</Button>
          </div>
        </form>
      </Panel>
      <div className="stack sticky">
        <Panel title="What this authorizes">
          <p>
            The agent may fund queries only for the approved services, within
            the per-job and lifetime caps, before expiry and while not revoked.
          </p>
          <p className="notice">
            Refunds restore available funds. They do not restore lifetime gross
            allocation. Revocation blocks new agent purchases; existing jobs can
            still settle or refund.
          </p>
        </Panel>
        <Panel title={review ? "Ready for wallet review" : "Wallet action"}>
          {review ? (
            <Details
              rows={[
                ["Agent", short(agent)],
                ["Approved services", allowed.join(", ")],
                ["Per query", `${perJob} USDC`],
                ["Lifetime cap", `${cap} USDC`],
                ["Deposit", `${deposit} USDC`],
                ["Expiry", new Date(expiry).toLocaleString()],
              ]}
            />
          ) : (
            <p>Review the policy above to enable signing. A saved signed transaction can be resumed here after reload.</p>
          )}
          <TransactionAction
            label="Create & fund vault"
            method="create_vault"
            args={args}
            disabled={!review}
            description={`Deposit ${deposit} test USDC into a new vault with the reviewed immutable agent policy. Test assets have no monetary value.`}
            onSuccess={(id) =>
              router.push(id != null ? `/agents/${String(id)}` : "/agents")
            }
          />
        </Panel>
      </div>
    </div>
  );
}
export function VaultDetail({ id }: { id: string }) {
  return (
    <>
      <PageTitle
        eyebrow="On-chain agent policy"
        title={`Vault #${id}`}
        description="Available balance, reserved escrow, and lifetime allocation are separate accounting measures."
      />
      <WalletGate>
        <VaultControls id={id} />
      </WalletGate>
    </>
  );
}
function VaultControls({ id }: { id: string }) {
  const w = useWallet(),
    q = useApi<Envelope<Vault>>(`/v1/vaults/${id}`, 10000),
    jobs = useApi<Envelope<Job[]>>(
      q.data ? `/v1/jobs?buyer=${q.data.data.owner}&limit=100` : null,
      15000,
    ),
    [amount, setAmount] = useState(""),
    [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  if (q.isPending) return <Skeleton />;
  if (q.error || !q.data)
    return <ErrorBox error={q.error} retry={() => void q.refetch()} />;
  const v = q.data.data,
    isOwner = w.address === v.owner,
    related =
      jobs.data?.data.filter(
        (j) =>
          j.terms.funding.tag === "Vault" && j.terms.funding.values[0] === id,
      ) ?? [];
  return (
    <>
      <div className="stats">
        <Stat
          label="Available"
          value={money(v.available)}
          detail="Test USDC · withdrawable by owner"
        />
        <Stat
          label="Pending escrow"
          value={money(v.pending)}
          detail="Locked in funded queries"
        />
        <Stat
          label="Lifetime allocated"
          value={money(v.gross_reserved_ever)}
          detail={`Gross cap: ${money(v.gross_cap)} USDC`}
        />
        <Stat
          label="Per-query limit"
          value={money(v.per_job_max)}
          detail="Maximum permitted escrow"
        />
      </div>
      <div className="split">
        <div className="stack">
          <Panel title="Policy & authority">
            <Pill tone={v.revoked ? "danger" : "success"}>
              {v.revoked ? "Revoked" : "Not revoked"}
            </Pill>
            <Details
              rows={[
                [
                  "Owner",
                  <span>
                    {short(v.owner)}
                    <CopyButton value={v.owner} />
                  </span>,
                ],
                [
                  "Agent signer",
                  <span>
                    {short(v.agent)}
                    <CopyButton value={v.agent} />
                  </span>,
                ],
                ["Expiry", time(v.expires_at)],
                [
                  "Approved service IDs",
                  <span>
                    {v.allowed.map((s) => (
                      <Link
                        key={s}
                        href={`/marketplace/${s}`}
                        className="text-link"
                        style={{ marginRight: 12 }}
                      >
                        #{s} ↗
                      </Link>
                    ))}
                  </span>,
                ],
              ]}
            />
            <p className="notice">
              A refunded job still counts toward lifetime gross allocation.
              Revocation cannot redirect a pending job’s payout or refund.
            </p>
          </Panel>
          <Panel title="Agent execution">
            <p>
              The dedicated agent signs locally. This browser does not hold its
              private key or impersonate the agent.
            </p>
            <pre
              className="code"
              style={{ marginTop: 16 }}
            >{`pnpm agent:listen --vault ${id}`}</pre>
            <Link href="/docs/agents" className="text-link">
              Runner setup, policy enforcement & recovery →
            </Link>
            {isOwner ? <WalletGate auth><AgentRunControls vault={v} queueBlockReason={v.revoked?'This agent policy is revoked. Create a new vault to queue another run.':Number(v.expires_at)<=Date.now()/1000?'This agent policy has expired. Create a new vault to queue another run.':BigInt(v.gross_reserved_ever)>=BigInt(v.gross_cap)?'This vault has reached its lifetime allocation. Create a new vault to queue another run.':null} /></WalletGate> : <p className="notice" style={{marginTop:16}}>Connect the vault owner wallet to queue and monitor local agent runs.</p>}
          </Panel>
          <Panel title="Test a denied purchase">
            <p>Check this vault against a current quote from a service outside its allowlist. The contract runs in Testnet RPC simulation; no signature or payment is submitted.</p>
            {isOwner ? <WalletGate auth><PolicyProbe vault={v} /></WalletGate> : <p className="notice">Connect the owner wallet to run this read-only policy check.</p>}
          </Panel>
          <Panel title="Associated queries">
            {jobs.isPending ? (
              <Skeleton rows={1} />
            ) : jobs.error ? (
              <ErrorBox error={jobs.error} retry={() => void jobs.refetch()} />
            ) : related.length ? (
              <JobsTable jobs={related} />
            ) : (
              <Empty title="No queries for this vault">
                Authorized agent-funded queries will appear here after
                confirmation.
              </Empty>
            )}
          </Panel>
        </div>
        <div className="stack sticky">
          <Panel title="Manage available funds">
            {!isOwner ? (
              <p>
                Connect the owner wallet to deposit, withdraw, or revoke this
                vault.
              </p>
            ) : (
              <>
                <div className="tabs">
                  <button
                    className={mode === "deposit" ? "active" : ""}
                    onClick={() => setMode("deposit")}
                  >
                    Deposit
                  </button>
                  <button
                    className={mode === "withdraw" ? "active" : ""}
                    onClick={() => setMode("withdraw")}
                  >
                    Withdraw
                  </button>
                </div>
                <Field label="Amount in test USDC">
                  <input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </Field>
                {mode === "deposit" && v.revoked && (
                  <p className="notice" style={{ marginTop: 16 }}>
                    This vault is permanently revoked. Depositing cannot restore
                    agent access. Withdraw any available funds or create a new
                    vault for future runs.
                  </p>
                )}
                <div style={{ marginTop: 20 }}>
                  <TransactionAction
                    label={
                      mode === "deposit"
                        ? "Review deposit"
                        : "Review withdrawal"
                    }
                    method={
                      mode === "deposit" ? "deposit_vault" : "withdraw_vault"
                    }
                    disabled={mode === "deposit" && v.revoked}
                    scope={`vault:${id}`}
                    args={() => {
                      const n = parseMoney(amount);
                      if (mode === "withdraw" && n > BigInt(v.available))
                        throw new Error(
                          "Withdrawal exceeds available funds. Pending escrow cannot be withdrawn.",
                        );
                      return { id: BigInt(id), value: n };
                    }}
                    description={
                      mode === "deposit"
                        ? "Move your Testnet USDC into this vault. Existing limits do not change."
                        : "Return available Testnet USDC to the immutable vault owner."
                    }
                    onSuccess={() => {
                      setAmount("");
                      void q.refetch();
                    }}
                  />
                </div>
              </>
            )}
          </Panel>
          {isOwner && (
            <Panel title="Revoke agent access">
              <p style={{ marginBottom: 18 }}>
                Immediately prevent new agent-funded jobs. Pending obligations
                remain intact and the owner can recover available funds.
              </p>
              <TransactionAction
                label={v.revoked ? "Already revoked" : "Revoke this agent"}
                method="revoke_vault"
                scope={`vault:${id}`}
                args={() => ({ id: BigInt(id) })}
                disabled={v.revoked}
                danger
                description="Revocation is permanent for this vault. It blocks new agent purchases without cancelling existing funded jobs."
                onSuccess={() => void q.refetch()}
              />
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

type PolicyProbeResult={source:string;submitted:boolean;transactionHash:null;vaultId:string;serviceId:string;threshold:string;contractError:string;contractErrorCode:number;rawRejection:string;unchanged:boolean;provider:string;before:{vault:Vault;providerUsdcAtomic:string};after:{vault:Vault;providerUsdcAtomic:string};asOfLedger:number};
function PolicyProbe({vault}:{vault:Vault}){
  const w=useWallet();
  const services=useApi<Envelope<Service[]>>('/v1/services?active=true&limit=100',30000);
  const [serviceId,setServiceId]=useState(''),[threshold,setThreshold]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<unknown>(null),[result,setResult]=useState<PolicyProbeResult|null>(null);
  const candidates=(services.data?.data.filter(service=>!vault.allowed.includes(service.id)&&service.terms.thresholds.length>0&&!!service.snapshot&&Number(service.snapshot.data.observed_at)+Number(service.terms.max_age)>Date.now()/1000+30)??[]).sort((a,b)=>Number(b.terms.timeout)-Number(a.terms.timeout));
  const selected=candidates.find(service=>service.id===(serviceId||candidates[0]?.id));
  const selectedThreshold=selected?.terms.thresholds.includes(threshold)?threshold:selected?.terms.thresholds[0]??'';
  const inactive=vault.revoked||Number(vault.expires_at)<=Date.now()/1000;
  async function probe(){
    if(!selected||!selectedThreshold)return;
    setBusy(true);setError(null);setResult(null);
    try{setResult(await api<PolicyProbeResult>(`/v1/vaults/${vault.id}/policy-probe`,{method:'POST',headers:{'x-csrf-token':w.csrf},body:JSON.stringify({serviceId:selected.id,threshold:selectedThreshold})}));}
    catch(caught){setError(caught);}finally{setBusy(false);}
  }
  return <div className="stack" style={{marginTop:18}}>
    {services.isPending?<Skeleton rows={1}/>:services.error?<ErrorBox error={services.error} retry={()=>void services.refetch()}/>:candidates.length?<>
      <Field label="Service outside allowlist"><select value={selected?.id??''} onChange={event=>{setServiceId(event.target.value);setThreshold('');setResult(null);}}>{candidates.map(service=><option key={service.id} value={service.id}>#{service.id} · {service.metadata?.title??`Service ${service.id}`}</option>)}</select></Field>
      <Field label="Published threshold"><select value={selectedThreshold} onChange={event=>{setThreshold(event.target.value);setResult(null);}}>{selected?.terms.thresholds.map(value=><option key={value} value={value}>{value} {selected.metadata?.scope.unit??'units'}</option>)}</select></Field>
      <Button className="secondary" busy={busy} disabled={inactive} onClick={()=>void probe()}>Simulate denied purchase</Button>
      {inactive&&<p className="notice" role="status">This policy is revoked or expired. Create an active vault to test its service allowlist.</p>}
    </>:<p className="notice">No active service with a fresh snapshot outside this vault&apos;s allowlist is available for this test.</p>}
    {!!error&&<ErrorBox error={error} retry={()=>void probe()}/>}
    {result&&<div className="notice policy-probe-result" role="status"><strong>Contract rejected: {result.contractError} #{result.contractErrorCode}</strong><p>Testnet RPC simulation at ledger {result.asOfLedger}. No transaction was submitted. Vault accounting and provider USDC balance were {result.unchanged?'unchanged':'changed'} before and after the check.</p><Details rows={[["Service",`#${result.serviceId}`],["Provider USDC",`${money(result.before.providerUsdcAtomic)} → ${money(result.after.providerUsdcAtomic)}`],["Vault available",`${money(result.before.vault.available)} → ${money(result.after.vault.available)}`]]}/></div>}
  </div>;
}

type AgentRun={id:string;vault_id:string;state:string;objective:{type:string;threshold?:string;maxPriceAtomic?:string;maxSteps?:number;maxTimeSeconds?:number;allowedServiceIds?:string[];errorCode?:string|null};trace:Array<{stage:string;serviceId?:string;threshold?:string;hash?:string;jobId?:string;answer?:boolean|null}>;stop_requested:boolean;created_at:string;updated_at:string};
function AgentRunControls({vault,queueBlockReason}:{vault:Vault;queueBlockReason:string|null}){
  const w=useWallet();
  const vaultId=vault.id;
  const [selectedServiceId,setSelectedServiceId]=useState(""),[threshold,setThreshold]=useState(""),
    [maxPriceInput,setMaxPriceInput]=useState(""),[maxSteps,setMaxSteps]=useState(6),[maxTimeSeconds,setMaxTimeSeconds]=useState(300),
    [cursor,setCursor]=useState(0),[busy,setBusy]=useState(""),[error,setError]=useState<unknown>(null);
  const services=useApi<Envelope<Service[]>>('/v1/services?active=true&limit=100',30000);
  const runs=useApi<{data:AgentRun[];nextCursor:number|null;source:string}>(`/v1/vaults/${vaultId}/agent-runs?limit=10&cursor=${cursor}`,5000);
  const candidates=(services.data?.data??[]).filter(service=>vault.allowed.includes(service.id)&&service.active&&!!service.snapshot&&Number(service.snapshot.data.observed_at)+Number(service.terms.max_age)>Date.now()/1000+30);
  const selected=candidates.find(service=>service.id===selectedServiceId)??candidates[0];
  const selectedThreshold=selected?.terms.thresholds.includes(threshold)?threshold:selected?.terms.thresholds[0]??"";
  const priceText=maxPriceInput|| (selected?money(selected.terms.price):"");
  let maxPriceAtomic:bigint|null=null;
  try{if(priceText)maxPriceAtomic=parseMoney(priceText);}catch{maxPriceAtomic=null;}
  const remaining=BigInt(vault.gross_cap)-BigInt(vault.gross_reserved_ever);
  const priceError=!priceText?"Choose a service first.":maxPriceAtomic===null?"Enter a positive amount with at most seven decimals.":maxPriceAtomic>BigInt(vault.per_job_max)||maxPriceAtomic>BigInt(vault.available)||maxPriceAtomic>remaining?"The ceiling exceeds this vault’s available or permitted budget.":null;
  const eligible=selected&&selectedThreshold&&maxPriceAtomic!==null?candidates.filter(service=>service.terms.template_id===selected.terms.template_id&&service.scope_tag.$bytes===selected.scope_tag.$bytes&&service.terms.thresholds.includes(selectedThreshold)&&BigInt(service.terms.price)<=maxPriceAtomic).sort((a,b)=>BigInt(a.terms.price)<BigInt(b.terms.price)?-1:BigInt(a.terms.price)>BigInt(b.terms.price)?1:BigInt(a.id)<BigInt(b.id)?-1:1).slice(0,6):[];
  const runObjective=selected&&selectedThreshold&&maxPriceAtomic!==null?{type:selected.terms.template_id===1?'inventory':'revenue',vaultId,templateId:selected.terms.template_id,scopeTag:selected.scope_tag.$bytes,threshold:selectedThreshold,maxPriceAtomic:String(maxPriceAtomic),maxSteps,maxTimeSeconds,allowedServiceIds:eligible.map(service=>service.id).sort((a,b)=>BigInt(a)<BigInt(b)?-1:1)}:null;
  const parsedObjective=runObjective?AgentObjective.safeParse(runObjective):null;
  const localBlock=queueBlockReason??(services.isPending?"Loading approved services…":services.error?"Approved services are unavailable. Retry before queuing.":!selected?"No fresh approved service is available for this vault.":priceError??(eligible.length===0?"No approved service fits this threshold and price ceiling.":parsedObjective&&!parsedObjective.success?"This service has invalid public policy fields. Choose another service.":null));
  async function action(path:string,body:object){
    setBusy(path);setError(null);
    try{await api(path,{method:'POST',headers:{'x-csrf-token':w.csrf},body:JSON.stringify(body)});setCursor(0);await runs.refetch();}
    catch(caught){setError(caught);}finally{setBusy("");}
  }
  const label=(state:string)=>({QUEUED:'Waiting for local runner',RUNNING:'Agent running',COMPLETED:'Run completed',FAILED:'Run failed',STOPPED:'Stopped before purchase',NEEDS_RECONCILIATION:'Original hash needs reconciliation'}[state]??state);
  return <div className="stack" style={{marginTop:20}}>
    <p className="notice">Start the command above on your own computer with the vault&apos;s local agent identity. A queued request can only spend within the on-chain allowlist, per-query limit, lifetime cap and available balance.</p>
    {services.isPending?<Skeleton rows={2}/>:services.error?<ErrorBox error={services.error} retry={()=>void services.refetch()}/>:candidates.length?<>
      <Field label="Target scope"><select value={selected?.id??""} onChange={event=>{setSelectedServiceId(event.target.value);setThreshold("");setMaxPriceInput("");}}>{candidates.map(service=><option key={service.id} value={service.id}>{service.metadata?.title??`Service #${service.id}`} · {service.terms.template_id===1?'Inventory':'Revenue'} · #{service.id}</option>)}</select></Field>
      <Field label="Required threshold"><select value={selectedThreshold} onChange={event=>setThreshold(event.target.value)}>{selected?.terms.thresholds.map(value=><option key={value} value={value}>{value} {selected.metadata?.scope.unit??'units'}</option>)}</select></Field>
      <Field label="Maximum price in test USDC"><input inputMode="decimal" value={priceText} onChange={event=>setMaxPriceInput(event.target.value)} aria-invalid={!!priceError} /></Field>
      <div className="grid two">
        <Field label="Maximum quote attempts"><select value={maxSteps} onChange={event=>setMaxSteps(Number(event.target.value))}><option value={1}>1 attempt</option><option value={3}>3 attempts</option><option value={6}>6 attempts</option></select></Field>
        <Field label="Maximum run time"><select value={maxTimeSeconds} onChange={event=>setMaxTimeSeconds(Number(event.target.value))}><option value={60}>1 minute</option><option value={300}>5 minutes</option><option value={900}>15 minutes</option></select></Field>
      </div>
      <p className="notice">The agent will compare up to {maxSteps} fresh quotes from {eligible.length} approved {eligible.length===1?'service':'services'} with this exact scope and threshold, choosing the lowest price. No purchase exceeds {priceText||'your ceiling'} test USDC.</p>
    </>:null}
    <Button busy={busy!==""} disabled={!!localBlock||!parsedObjective?.success} onClick={()=>{if(parsedObjective?.success)void action(`/v1/vaults/${vaultId}/agent-runs`,{objective:parsedObjective.data});}}>Queue agent run</Button>
    {localBlock&&<p className="notice" role="status">{localBlock}</p>}
    {!!error&&<ErrorBox error={error} retry={()=>void runs.refetch()}/>}
    {runs.isPending?<Skeleton rows={1}/>:runs.error?<ErrorBox error={runs.error} retry={()=>void runs.refetch()}/>:runs.data?.data.length?<div className="stack" aria-label="Agent run history" style={{minWidth:0}}>{runs.data.data.map(run=><article className="agent-run-card" key={run.id}>
      <div className="agent-run-card-header"><strong>{label(run.state)}</strong><time dateTime={run.created_at}>{new Date(run.created_at).toLocaleString()}</time></div>
      <p className="agent-run-id"><span>{run.objective.type} objective{run.objective.threshold?` · threshold ${run.objective.threshold}`:''}{run.objective.maxPriceAtomic?` · ceiling ${money(run.objective.maxPriceAtomic)} test USDC`:''}</span><span className="mono">{run.id}</span></p>
      {run.objective.errorCode&&<p role="status">Agent report: {run.objective.errorCode.replaceAll('_',' ').toLowerCase()}.</p>}
      {run.trace.length?<ol>{run.trace.map((event,index)=><li key={`${run.id}-${index}`}><span>{event.stage.replaceAll('_',' ').toLowerCase()}</span>{event.serviceId&&<> · service #{event.serviceId}</>}{event.threshold&&<> · threshold {event.threshold}</>}{event.jobId&&<> · <Link className="text-link" href={`/jobs/${event.jobId}`}>job #{event.jobId}</Link></>}{event.hash&&<> · <a className="text-link" href={explorer(event.hash)} target="_blank" rel="noreferrer">Testnet transaction ↗</a></>}</li>)}</ol>:<p>Waiting for the local runner to report a step. No transaction has been inferred.</p>}
      {(run.state==='QUEUED'||run.state==='RUNNING')&&<Button className="secondary" busy={busy!==""} onClick={()=>void action(`/v1/agent-runs/${run.id}/stop`,{})}>Request stop</Button>}
      {run.state==='NEEDS_RECONCILIATION'&&<><p>Resume this same run ID to recheck its saved transaction hash. A new purchase is blocked until this run is resolved.</p><Button className="secondary" busy={busy!==""} onClick={()=>void action(`/v1/agent-runs/${run.id}/resume`,{})}>Resume same run</Button></>}
    </article>)}</div>:<p className="notice">No agent runs have been requested for this vault. Queuing a run does not sign or submit a transaction until your local listener claims it.</p>}
    <div className="form-actions">{cursor>0&&<Button className="secondary" onClick={()=>setCursor(Math.max(0,cursor-10))}>Newer runs</Button>}{runs.data?.nextCursor!=null&&<Button className="secondary" onClick={()=>setCursor(runs.data!.nextCursor!)}>Older runs</Button>}</div>
  </div>;
}
