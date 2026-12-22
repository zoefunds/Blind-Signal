"use client";
import "@/lib/zod-csp";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api, ApiError, short, explorer, money } from "@/lib/api";
import { Button, ErrorBox, Modal, Details } from "./ui";
import type { Signer, Mutation } from "../../../packages/sdk/src/index";
import manifest from "../../../deployments/testnet.json";
import { classifyTransactionError } from "@/lib/transaction-state";
import { providerProfileReview, providerProfileSignedArgs } from "@/lib/provider-profile-review";
const NETWORK = "Test SDF Network ; September 2015";
type ReviewRow = [string, string];
function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}
function publicReviewRows(method: Mutation, value: unknown): ReviewRow[] {
  const args = asRecord(value), params = asRecord(args.params), quote = asRecord(args.quote);
  const rows: ReviewRow[] = providerProfileReview(method, args);
  if (typeof args.id === "bigint") rows.push([method === "create_agent_job" ? "Vault" : "Target ID", args.id.toString()]);
  if (typeof quote.service_id === "bigint") rows.push(["Service", quote.service_id.toString()]);
  if (typeof quote.threshold === "bigint") rows.push(["Threshold", quote.threshold.toString()]);
  if (typeof quote.snapshot_version === "bigint") rows.push(["Snapshot", `v${quote.snapshot_version}`]);
  const amount = method === "create_direct_job" || method === "create_agent_job"
    ? quote.price : method === "create_vault" ? params.deposit
      : method === "create_service" ? params.price
        : method === "update_service_price" ? args.price
          : method === "deposit_vault" || method === "withdraw_vault" ? args.value : undefined;
  if (["create_direct_job", "create_agent_job", "create_vault", "create_service", "update_service_price", "deposit_vault", "withdraw_vault"].includes(method) &&
      (typeof amount !== "bigint" || amount <= 0n))
    throw new Error("REVIEW_AMOUNT_INVALID");
  if (typeof amount === "bigint") rows.push([
    method === "create_direct_job" || method === "create_agent_job" ? "Escrow" :
      method === "update_service_price" || method === "create_service" ? "Future price" :
        method === "withdraw_vault" ? "Withdrawal" : "Deposit",
    `${money(amount)} test USDC`,
  ]);
  if (method === "create_vault") {
    if (typeof params.agent === "string") rows.push(["Agent", params.agent]);
    if (Array.isArray(params.allowed) && params.allowed.every(id => typeof id === "bigint"))
      rows.push(["Approved services", params.allowed.map(id => id.toString()).join(", ")]);
    if (typeof params.per_job_max === "bigint") rows.push(["Per-query cap", `${money(params.per_job_max)} test USDC`]);
    if (typeof params.gross_cap === "bigint") rows.push(["Lifetime gross cap", `${money(params.gross_cap)} test USDC`]);
    if (typeof params.expires_at === "bigint") rows.push(["Policy expiry", new Date(Number(params.expires_at) * 1000).toISOString()]);
  }
  if (method === "create_service") {
    if (Array.isArray(params.thresholds) && params.thresholds.every(tier => typeof tier === "bigint"))
      rows.push(["Threshold tiers", params.thresholds.map(tier => tier.toString()).join(", ")]);
    if (typeof params.timeout === "bigint") rows.push(["Proof timeout", `${params.timeout} seconds`]);
    if (typeof params.max_age === "bigint") rows.push(["Maximum snapshot age", `${params.max_age} seconds`]);
  }
  if (method === "set_service_active" && typeof args.active === "boolean")
    rows.push(["New availability", args.active ? "Active" : "Inactive"]);
  return rows;
}
function signedArgs(method: Mutation, values: unknown[]): Record<string, unknown> {
  const profile = providerProfileSignedArgs(method, values);
  if (profile) return profile;
  const [first, second] = values;
  if (method === "create_direct_job") return { quote: second };
  if (method === "create_agent_job") return { id: first, quote: second };
  if (method === "create_vault" || method === "create_service") return { params: second };
  if (method === "deposit_vault" || method === "withdraw_vault") return { id: first, value: second };
  if (method === "update_service_price") return { id: first, price: second };
  if (method === "set_service_active") return { id: first, active: second };
  return { id: first };
}
function savedTransaction(raw: string | null): { hash: string; scope: string | null; signedXdr: string | null; stage: "SIGNED" | "PENDING" } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { hash?: unknown; scope?: unknown; signedXdr?: unknown; stage?: unknown };
    if (typeof parsed.hash === "string" && /^[a-f0-9]{64}$/.test(parsed.hash))
      return { hash: parsed.hash, scope: typeof parsed.scope === "string" ? parsed.scope : null,
        signedXdr: typeof parsed.signedXdr === "string" && parsed.signedXdr.length <= 65536 ? parsed.signedXdr : null,
        stage: parsed.stage === "SIGNED" ? "SIGNED" : "PENDING" };
  } catch {
    if (/^[a-f0-9]{64}$/.test(raw)) return { hash: raw, scope: null, signedXdr: null, stage: "PENDING" };
  }
  return null;
}
type Wallet = {
  address: string;
  network: string;
  authenticated: boolean;
  restoring: boolean;
  sessionCheckUnavailable: boolean;
  csrf: string;
  connect: () => Promise<void>;
  authenticate: () => Promise<void>;
  disconnect: () => Promise<void>;
  signer: () => Promise<Signer>;
  notify: (s: string) => void;
};
const Context = createContext<Wallet | null>(null);
export function useWallet() {
  const v = useContext(Context);
  if (!v) throw new Error("Wallet provider missing");
  return v;
}
export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient()),
    [address, setAddress] = useState(""),
    [network, setNetwork] = useState(""),
    [authenticated, setAuth] = useState(false),
    [restoring, setRestoring] = useState(true),
    [sessionCheckUnavailable, setSessionCheckUnavailable] = useState(false),
    [csrf, setCsrf] = useState(""),
    [message, notify] = useState(""),
    [error, setError] = useState<unknown>(null),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const saved = sessionStorage.getItem("bs-wallet");
    if (!saved) { setRestoring(false); return; }
    let active = true;
    async function restore() {
      try {
        const w = await import("@stellar/freighter-api");
        const connection = await w.isConnected();
        if (!connection.isConnected) throw new Error("WALLET_NOT_CONNECTED");
        const a = await w.getAddress();
        if (a.error || !a.address) throw new Error("WALLET_ADDRESS_UNAVAILABLE");
        const n = await w.getNetworkDetails();
        if (!active) return;
        if (!n.error) setNetwork(n.networkPassphrase);
        setAddress(a.address);
        sessionStorage.setItem("bs-wallet", a.address);
        if (a.address !== saved) {
          client.clear();
          setAuth(false);
          setCsrf("");
          sessionStorage.removeItem("bs-csrf");
          notify("Wallet account changed. Review the action again. Previous account data was cleared.");
          return;
        }
        let session: { address: string } | null = null;
        try {
          let lastError: unknown;
          for (let attempt = 0; attempt < 3; attempt++) {
            try { session = await api<{ address: string }>("/v1/auth/session"); lastError = null; break; }
            catch (caught) {
              lastError = caught;
              if (caught instanceof ApiError && caught.status < 500 && caught.status !== 429) break;
              if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
            }
          }
          if (!session) throw lastError ?? new Error("SESSION_CHECK_UNAVAILABLE");
        }
        catch (caught) {
          if (active) {
            setAuth(false);
            setCsrf("");
            const transient = !(caught instanceof ApiError) || caught.status >= 500 || caught.status === 429;
            setSessionCheckUnavailable(transient);
            if (!transient) sessionStorage.removeItem("bs-csrf");
          }
          return;
        }
        if (!active) return;
        setSessionCheckUnavailable(false);
        const matches = session.address === a.address;
        setAuth(matches);
        setCsrf(matches ? sessionStorage.getItem("bs-csrf") ?? "" : "");
        if (!matches) sessionStorage.removeItem("bs-csrf");
      } catch {
        if (!active) return;
        client.clear();
        setAddress("");
        setAuth(false);
        setCsrf("");
        setSessionCheckUnavailable(false);
        sessionStorage.removeItem("bs-wallet");
        sessionStorage.removeItem("bs-csrf");
      } finally {
        if (active) setRestoring(false);
      }
    }
    void restore();
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(""), 6000);
    return () => clearTimeout(timer);
  }, [message]);
  function adoptAddress(next: string) {
    if (address && next !== address) {
      client.clear();
      setAuth(false);
      setCsrf("");
      setSessionCheckUnavailable(false);
      sessionStorage.removeItem("bs-csrf");
      notify("Wallet account changed. Review the action again. Previous account data was cleared.");
    }
    setAddress(next);
    sessionStorage.setItem("bs-wallet", next);
  }
  async function signer(): Promise<Signer> {
    const w = await import("@stellar/freighter-api");
    const a = await w.getAddress(),
      n = await w.getNetworkDetails();
    if (a.error || n.error || !a.address)
      throw new Error("Reconnect your wallet to continue.");
    setNetwork(n.networkPassphrase);
    if (n.networkPassphrase !== NETWORK)
      throw new Error(
        "Select Stellar Testnet in your wallet. Signing is disabled on other networks.",
      );
    if (address && a.address !== address) {
      adoptAddress(a.address);
      throw new Error("Your wallet account changed. Review the action again.");
    }
    return {
      publicKey: a.address,
      networkPassphrase: n.networkPassphrase,
      signTransaction: async (xdr) => {
        const current = await w.getNetworkDetails();
        if (current.error || current.networkPassphrase !== NETWORK)
          throw new Error("Wallet network changed. Select Testnet.");
        const account = await w.getAddress();
        if (account.error || !account.address)
          throw new Error("Wallet account unavailable. Reconnect before signing.");
        if (account.address !== a.address) {
          adoptAddress(account.address);
          throw new Error("Your wallet account changed. Review the action again.");
        }
        const result = await w.signTransaction(xdr, {
          networkPassphrase: NETWORK,
          address: a.address,
        });
        if (result.error || !result.signedTxXdr)
          throw new Error(
            result.error?.message ??
              "Signature declined. No transaction submitted.",
          );
        if (result.signerAddress !== a.address)
          throw new Error("Unexpected signing account");
        return result.signedTxXdr;
      },
    };
  }
  async function connect() {
    setOpen(true);
    setBusy(true);
    setError(null);
    try {
      const w = await import("@stellar/freighter-api");
      if (!(await w.isConnected()).isConnected)
        throw new Error("Install the Varial wallet extension, then retry.");
      const a = await w.requestAccess();
      if (a.error || !a.address)
        throw new Error(a.error?.message ?? "Wallet access declined");
      const n = await w.getNetworkDetails();
      adoptAddress(a.address);
      setNetwork(n.networkPassphrase);
      if (n.networkPassphrase !== NETWORK)
        throw new Error(
          "Connected in read-only mode. Select Stellar Testnet in your wallet before signing.",
        );
      setOpen(false);
      notify("Wallet connected to Stellar Testnet");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function authenticate() {
    const s = await signer();
    const c = await api<{ nonce: string; message: string }>(
      "/v1/auth/challenge",
      { method: "POST", body: JSON.stringify({ address: s.publicKey }) },
    );
    const w = await import("@stellar/freighter-api");
    const current = await w.getNetworkDetails();
    if (current.error || current.networkPassphrase !== NETWORK)
      throw new Error("Wallet network changed. Select Stellar Testnet before signing in.");
    const account = await w.getAddress();
    if (account.error || !account.address)
      throw new Error("Wallet account unavailable. Reconnect before signing in.");
    if (account.address !== s.publicKey) {
      adoptAddress(account.address);
      throw new Error("Your wallet account changed. Start sign-in again.");
    }
    const r = await w.signMessage(c.message, {
      address: s.publicKey,
      networkPassphrase: NETWORK,
    });
    if (r.error || !r.signedMessage)
      throw new Error(r.error?.message ?? "Authentication declined");
    if (r.signerAddress !== s.publicKey)
      throw new Error("The wallet signed with a different account. Reconnect and retry.");
    const session = await api<{ csrfToken: string }>("/v1/auth/verify", {
      method: "POST",
      body: JSON.stringify({
        nonce: c.nonce,
        address: s.publicKey,
        signature:
          typeof r.signedMessage === "string"
            ? r.signedMessage
            : r.signedMessage.toString("base64"),
        client: "browser",
      }),
    });
    setCsrf(session.csrfToken);
    sessionStorage.setItem("bs-csrf", session.csrfToken);
    setAuth(true);
    setSessionCheckUnavailable(false);
    notify("Wallet ownership verified");
  }
  async function disconnect() {
    if (authenticated)
      await api("/v1/auth/logout", {
        method: "POST",
        headers: { "x-csrf-token": csrf },
      });
    setAddress("");
    setAuth(false);
    setCsrf("");
    setSessionCheckUnavailable(false);
    sessionStorage.removeItem("bs-wallet");
    sessionStorage.removeItem("bs-csrf");
    client.clear();
    notify("Disconnected from this application");
  }
  return (
    <QueryClientProvider client={client}>
      <Context.Provider
        value={{
          address,
          network,
          authenticated,
          restoring,
          sessionCheckUnavailable,
          csrf,
          connect,
          authenticate,
          disconnect,
          signer,
          notify,
        }}
      >
        {children}
        <div className="toast" role="status" aria-live="polite">
          {message}
        </div>
        <Modal
          open={open}
          onOpenChange={setOpen}
          title="Connect your wallet"
          description="Your keys stay in your wallet. BlindSignal uses Stellar Testnet exclusively."
        >
          {!!error && <ErrorBox error={error} />}
          <a
            href="https://varialwallet.com/"
            target="_blank"
            rel="noreferrer"
            className="text-link"
          >
            Get Varial ↗
          </a>
          <Button busy={busy} onClick={() => void connect()}>
            Connect Varial
          </Button>
        </Modal>
      </Context.Provider>
    </QueryClientProvider>
  );
}
export function WalletGate({
  children,
  auth = false,
}: {
  children: ReactNode;
  auth?: boolean;
}) {
  const w = useWallet();
  const [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  if (w.restoring) return <div className="empty" role="status">Checking saved wallet…</div>;
  if (w.sessionCheckUnavailable) return <div className="empty" role="status">
    <h2>Session check unavailable</h2>
    <p>Your wallet session could not be checked right now. Your wallet has not been asked to sign again.</p>
    <Button onClick={() => window.location.reload()}>Retry session check</Button>
  </div>;
  if (w.address && (!auth || w.authenticated)) return children;
  return (
    <div className="empty">
      <h2>
        {w.address ? "Verify wallet ownership" : "Your workspace starts here"}
      </h2>
      <p>
        {w.address
          ? "Sign a short-lived message to securely access your profile and provider tools. This does not move funds."
          : "Connect a Testnet wallet to see your activity and manage your funds. Public exploration is always available."}
      </p>
      {!!error && <ErrorBox error={error} />}
      <Button
        busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await (w.address ? w.authenticate() : w.connect());
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        {w.address ? "Sign in with wallet" : "Connect wallet"}
      </Button>
    </div>
  );
}
export function TransactionAction({
  label,
  method,
  args,
  description,
  onSuccess,
  danger = false,
  disabled = false,
  scope = "global",
}: {
  label: string;
  method: Mutation;
  args: () => Promise<object> | object;
  description: string;
  onSuccess?: (result: unknown) => void;
  danger?: boolean;
  disabled?: boolean;
  scope?: string;
}) {
  const wallet = useWallet();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [fee, setFee] = useState(""),
    [hash, setHash] = useState(""),
    [savedScope, setSavedScope] = useState<string | null>(null),
    [canRetry, setCanRetry] = useState(false),
    [status, setStatus] = useState(""),
    [intent, setIntent] = useState<object | null>(null),
    [reviewRows, setReviewRows] = useState<ReviewRow[]>([]),
    [signedVerified, setSignedVerified] = useState(false);
  const key = `bs-pending:${manifest.deploymentId}:${wallet.address}:${method}`;
  const ownsPending = savedScope === scope;
  useEffect(() => {
    let active = true;
    const prior = savedTransaction(localStorage.getItem(key));
    if (!open) setError(null);
    setReviewRows([]);
    setSignedVerified(false);
    setFee("");
    if (prior) {
      setHash(prior.hash);
      setSavedScope(prior.scope);
      setStatus(prior.stage);
      setCanRetry(false);
      if (prior.signedXdr) void (async () => {
        try {
          const { Address, TransactionBuilder, scValToNative } = await import("@stellar/stellar-sdk");
          const signed = TransactionBuilder.fromXDR(prior.signedXdr!, NETWORK) as import("@stellar/stellar-sdk").Transaction;
          const signedHash = Array.from(signed.hash(), byte => byte.toString(16).padStart(2, "0")).join("");
          const op = signed.operations[0];
          if (signedHash !== prior.hash || signed.source !== wallet.address || signed.signatures.length === 0 ||
              signed.operations.length !== 1 || op.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract" ||
              Address.fromScAddress(op.func.invokeContract.contractAddress).toString() !== manifest.protocolId ||
              op.func.invokeContract.functionName.toString() !== method)
            throw new Error("SAVED_TRANSACTION_MISMATCH");
          const rows = publicReviewRows(method, signedArgs(method, op.func.invokeContract.args.map(scValToNative)));
          if (active) {
            setReviewRows(rows);
            setFee((Number(signed.fee) / 1e7).toFixed(7));
            setSignedVerified(true);
          }
        } catch {
          if (active) setError(new Error("The saved signed transaction could not be validated for this wallet and action. It will not be submitted."));
        }
      })();
    } else {
      setHash("");
      setSavedScope(null);
      setStatus("");
      setIntent(null);
      setCanRetry(false);
    }
    return () => { active = false; };
  }, [key]);
  async function review() {
    if (wallet.restoring) {
      setError(new Error("Checking the saved wallet. Retry when the account check finishes."));
      return;
    }
    if (!wallet.address) {
      await wallet.connect();
      return;
    }
    setOpen(true);
    setBusy(true);
    try {
      if (hash && (status === "PENDING" || status === "SIGNED")) return;
      setError(null);
      if (status === "FAILED") setHash("");
      const signer = await wallet.signer();
      const value = await args();
      const { BlindSignalClient } =
        await import("../../../packages/sdk/src/index");
      const c = new BlindSignalClient(manifest, signer);
      const prepared = await c.buildMutation(method, value, signer.publicKey);
      setFee((Number(prepared.transaction.fee) / 1e7).toFixed(7));
      setIntent(value);
      setReviewRows(publicReviewRows(method, value));
      setStatus("REVIEW");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!intent) return;
    setBusy(true);
    setError(null);
    setStatus("SIGNING");
    try {
      const { BlindSignalClient } =
        await import("../../../packages/sdk/src/index");
      const c = new BlindSignalClient(manifest, await wallet.signer());
      await c.signMutation(method, intent, (signedHash, signedXdr) => {
        localStorage.setItem(key, JSON.stringify({ hash: signedHash, scope, signedXdr, stage: "SIGNED" }));
        setHash(signedHash);
        setSavedScope(scope);
        setSignedVerified(true);
      });
      setStatus("SIGNED");
      setCanRetry(false);
    } catch (e) {
      if (
        e instanceof Error &&
        (e.message === "QUOTE_EXPIRED_AFTER_SIGNING" ||
          e.message === "QUOTE_CHANGED_AFTER_SIGNING" ||
          e.message === "QUOTE_RECHECK_UNAVAILABLE")
      ) {
        setIntent(null);
        setStatus("SIGNED");
        setError(
          new Error(
            e.message === "QUOTE_EXPIRED_AFTER_SIGNING"
              ? "The quote expired while your wallet was open. BlindSignal did not submit the signed transaction. Keep its hash until the network and expiry checks allow it to be cleared."
              : e.message === "QUOTE_CHANGED_AFTER_SIGNING"
                ? "The service terms changed while your wallet was open. BlindSignal did not submit the signed transaction. Keep its hash until the network and expiry checks allow it to be cleared."
                : "Current service terms could not be verified after wallet signing. BlindSignal did not submit the signed transaction. Retry its submission when Testnet RPC is available.",
          ),
        );
        return;
      }
      const resolution = classifyTransactionError(e, savedTransaction(localStorage.getItem(key))?.hash ?? null);
      if (resolution === "FAILED") {
        localStorage.removeItem(key);
        setError(new Error("The transaction was rejected or failed on Stellar Testnet. The contract action did not complete; an XLM network fee may still apply. Review current terms before retrying."));
      } else setError(e);
      setStatus(resolution);
    } finally {
      setBusy(false);
    }
  }
  async function reconcile() {
    setBusy(true);
    try {
      const r = await api<{ status: string }>(`/v1/transactions/${hash}`);
      setStatus(r.status === "NOT_FOUND" ? "PENDING" : r.status);
      setCanRetry(r.status === "NOT_FOUND" && ownsPending && !!savedTransaction(localStorage.getItem(key))?.signedXdr);
      if (r.status === "SUCCESS" || r.status === "FAILED") {
        localStorage.removeItem(key);
        if (r.status === "SUCCESS") {
          wallet.notify("Transaction confirmed. Refreshing chain state.");
          void api("/v1/transactions/observe", {
            method: "POST",
            body: JSON.stringify({ hash }),
          }).catch(() => {});
          if (ownsPending) onSuccess?.(undefined);
          else window.location.reload();
        } else setError(new Error("The transaction failed on Stellar Testnet. The contract action did not complete; an XLM network fee may still apply. Review current terms before retrying."));
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function rebroadcast() {
    const saved = savedTransaction(localStorage.getItem(key));
    if (!ownsPending || !saved?.signedXdr || saved.hash !== hash) return;
    setBusy(true);
    setError(null);
    let walletValidated = false;
    try {
      const signer = await wallet.signer();
      if (signer.publicKey !== wallet.address) throw new Error("Your wallet account changed. Review the action again.");
      walletValidated = true;
      setCanRetry(false);
      localStorage.setItem(key, JSON.stringify({ hash, scope, signedXdr: saved.signedXdr, stage: "PENDING" }));
      setStatus("PENDING");
      const { BlindSignalClient } = await import("../../../packages/sdk/src/index");
      const c = new BlindSignalClient(manifest);
      const r = await c.recoverSigned<unknown>(method, hash, saved.signedXdr, wallet.address);
      setStatus(r.status);
      if (r.status === "SUCCESS") {
        localStorage.removeItem(key);
        wallet.notify("Transaction confirmed on Stellar Testnet");
        void api("/v1/transactions/observe", {method:"POST",body:JSON.stringify({hash})}).catch(()=>{});
        onSuccess?.(r.result);
      }
    } catch (e) {
      if (!walletValidated) {
        setStatus(saved.stage);
        setError(e);
        return;
      }
      if (e instanceof Error && /^SAVED_(?:PURCHASE_(?:EXPIRED|CHANGED|RECHECK_UNAVAILABLE)|TRANSACTION_(?:EXPIRED|UNBOUNDED|INVALID|MISMATCH|OPERATION_MISMATCH))$/.test(e.message)) {
        if (saved.stage === "SIGNED" && e.message === "SAVED_PURCHASE_RECHECK_UNAVAILABLE") {
          localStorage.setItem(key, JSON.stringify({ hash, scope, signedXdr: saved.signedXdr, stage: "SIGNED" }));
          setStatus("SIGNED");
          setError(new Error("Current service terms could not be checked. Nothing was submitted. Try again when the Testnet RPC is available."));
        } else if (saved.stage === "SIGNED") {
          localStorage.setItem(key, JSON.stringify({ hash, scope, signedXdr: saved.signedXdr, stage: "SIGNED" }));
          setStatus("SIGNED");
          setError(new Error("Submission is blocked by current terms, expiry, or transaction validation. Keep this hash until the network and account-sequence checks allow you to clear the signature."));
        } else {
          setStatus("PENDING");
          setError(new Error("The original transaction hash is unresolved. This resubmission was blocked by current terms or validation. Check that hash before starting any new transaction."));
        }
        return;
      }
      const resolution = classifyTransactionError(e, hash);
      if (resolution === "FAILED") localStorage.removeItem(key);
      setStatus(resolution);
      setError(e);
    } finally {setBusy(false);}
  }
  async function discardSigned() {
    const saved = savedTransaction(localStorage.getItem(key));
    if (!ownsPending || !saved?.signedXdr || saved.stage !== "SIGNED" || saved.hash !== hash) return;
    setBusy(true);
    setError(null);
    try {
      const signer = await wallet.signer();
      if (signer.publicKey !== wallet.address) throw new Error("Reconnect the original Testnet wallet before clearing this signature.");
      const status = await api<{ status: string }>(`/v1/transactions/${hash}`);
      if (status.status !== "NOT_FOUND") throw new Error("This hash has a network result. Check its transaction status before clearing it.");
      const { TransactionBuilder, Horizon } = await import("@stellar/stellar-sdk");
      const signed = TransactionBuilder.fromXDR(saved.signedXdr, manifest.networkPassphrase) as import("@stellar/stellar-sdk").Transaction;
      const actual = Array.from(signed.hash(), byte => byte.toString(16).padStart(2, "0")).join("");
      if (actual !== hash || signed.source !== wallet.address || signed.signatures.length === 0)
        throw new Error("The saved signature does not match this wallet and hash. Keep the hash for reconciliation.");
      const maxTime = signed.timeBounds?.maxTime;
      if (!maxTime || BigInt(maxTime) === 0n) throw new Error("This signature has no finite expiry. Keep its hash for reconciliation.");
      const { BlindSignalClient } = await import("../../../packages/sdk/src/index");
      const ledger = await new BlindSignalClient(manifest).ledger();
      if (ledger.timestamp <= BigInt(maxTime) + 20n)
        throw new Error("This signed transaction can still execute. Keep its hash and wait until its time limit has passed before clearing it.");
      const horizon = new Horizon.Server(manifest.horizonUrl);
      try {
        await horizon.transactions().transaction(hash).call();
        throw new Error("Horizon has a result for this transaction. Check its status before clearing it.");
      } catch (lookupError) {
        const { isHorizonNotFound } = await import("@/lib/trustline-intent");
        if (!isHorizonNotFound(lookupError)) throw lookupError;
      }
      const account = await horizon.loadAccount(wallet.address);
      if (BigInt(account.sequence) >= BigInt(signed.sequence))
        throw new Error("This account sequence has been used while the hash is unresolved. Keep the signature and check the ledger before starting another transaction.");
      localStorage.removeItem(key);
      setHash("");
      setSavedScope(null);
      setIntent(null);
      setStatus("");
      setOpen(false);
      wallet.notify("Expired signature cleared after hash and account-sequence checks.");
    } catch (e) {
      setError(e);
    } finally {setBusy(false);}
  }
  return (
    <>
      <Button
        className={danger ? "danger-button" : ""}
        disabled={wallet.restoring || (disabled && !(hash && (status === "PENDING" || status === "SIGNED")))}
        onClick={() => void review()}
      >
        {hash && (status === "PENDING" || status === "SIGNED")
          ? ownsPending ? status === "SIGNED" ? "Review signed transaction" : "Resume transaction" : "Reconcile pending transaction"
          : label}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={status === "SUCCESS" ? "Confirmed on Testnet" : label}
        description={hash && (status === "SIGNED" || status === "PENDING")
          ? "This is a saved signed transaction. Review its validated public terms below; current service or form values may differ. A purchase is checked again against live terms before submission."
          : description}
      >
        <p className="notice">
          STELLAR TESTNET · Test assets have no monetary value.
        </p>
        {!!error && <ErrorBox error={error} />}
        <Details
          rows={[
            ["Signer", short(wallet.address)],
            [
              status === "SIGNED" || status === "PENDING" ? "Signed network fee" : "Network fee estimate",
              fee ? `${fee} XLM` : status === "SIGNED" || status === "PENDING" ? "Unavailable until signed XDR validates" : "Preparing simulation…",
            ],
            ["Deployment", short(manifest.deploymentId)],
            ["Contract", manifest.protocolId],
            ["Action", method],
            ...reviewRows,
          ]}
        />
        {hash && (
          <a
            className="text-link break"
            href={explorer(hash)}
            target="_blank"
            rel="noreferrer"
          >
            Inspect transaction {short(hash)} ↗
          </a>
        )}
        {status === "SIGNED" ? (
          <>
            <p className="notice" role="status">Your wallet returned a signature. No transaction has been submitted by BlindSignal. Review the amount, signer and contract above, then submit explicitly. A wallet can return a signature even if its prompt closes unexpectedly.</p>
            <Button busy={busy} disabled={!ownsPending || !signedVerified} onClick={() => void rebroadcast()}>
              Submit signed transaction on Testnet
            </Button>
            <Button className="secondary" disabled={busy} onClick={() => void discardSigned()}>Check if safe to discard</Button>
          </>
        ) : status === "PENDING" ? (
          <>
            <p>
              This saved transaction hash is unresolved. Check its status before
              attempting another transaction.
            </p>
            <Button busy={busy} onClick={() => void reconcile()}>
              Check transaction status
            </Button>
            {canRetry && <>
              <p className="notice">The RPC has not found this hash. Resubmission uses the identical signed transaction and hash; your wallet will not sign again.</p>
              <Button className="secondary" busy={busy} onClick={() => void rebroadcast()}>
                Resubmit same signed transaction
              </Button>
            </>}
          </>
        ) : status === "SUCCESS" ? (
          <Button onClick={() => setOpen(false)}>Done</Button>
        ) : status === "FAILED" ? (
          <Button busy={busy} onClick={() => void review()}>
            Review current terms
          </Button>
        ) : (
          <Button
            busy={busy}
            disabled={!intent}
            onClick={() => void confirm()}
          >
            Review in wallet & sign
          </Button>
        )}
      </Modal>
    </>
  );
}
