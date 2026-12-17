import {
  Address,
  Contract,
  TransactionBuilder,
  rpc,
  nativeToScVal,
  scValToNative,
  type Transaction,
} from "@stellar/stellar-sdk";
import { Client } from "../../contracts/src/client.ts";
import type {
  Job,
  Vault,
  Service,
  Snapshot,
  Quote,
  Config,
  Counters,
  Accounting,
  Provider,
  ServiceParams,
  SnapshotParams,
  VaultParams,
} from "../../contracts/src/types.ts";
import {
  parseDeployment,
  NETWORK,
  SAC,
  type Deployment,
} from "../../config/src/index.ts";
export * from "../../contracts/src/types.ts";
export type Signer = {
  publicKey: string;
  networkPassphrase: string;
  signTransaction: (xdr: string) => Promise<string>;
};
export type TxResult<T> =
  | { hash: string; status: "SUCCESS"; ledger: number; result: T }
  | { hash: string; status: "PENDING" };
export type PublicProofBundle = {
  proofHex: string;
  signalsHex: string[];
  vkHash: string;
};
export type SubmissionCallback = (hash: string, signedXdr: string) => void | Promise<void>;
export type ProofBundle = PublicProofBundle;
export type TestnetDeployment = Deployment;
export type MoneyAtomic = bigint & { readonly __moneyAtomic: unique symbol };
export type FieldElement = bigint & { readonly __fieldElement: unique symbol };
const BN254_FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
function decodeHex(value: string, length: number) {
  if (!new RegExp(`^[a-f0-9]{${length * 2}}$`).test(value))
    throw new Error("PROOF_BUNDLE_FORMAT");
  return Uint8Array.from(value.match(/../g)!, (part) => parseInt(part, 16));
}
export const MUTATIONS = [
  "register_provider",
  "update_provider",
  "create_service",
  "update_service_price",
  "set_service_active",
  "publish_snapshot",
  "create_direct_job",
  "create_vault",
  "deposit_vault",
  "withdraw_vault",
  "revoke_vault",
  "create_agent_job",
  "settle_job",
  "refund_job",
] as const;
export type Mutation = (typeof MUTATIONS)[number];
export class BlindSignalClient {
  readonly deployment: Deployment;
  readonly server: rpc.Server;
  readonly abi: Client;
  constructor(
    manifest: unknown,
    readonly signer?: Signer,
  ) {
    this.deployment = parseDeployment(manifest);
    this.server = new rpc.Server(this.deployment.rpcUrl);
    this.abi = new Client({
      contractId: this.deployment.protocolId,
      rpcUrl: this.deployment.rpcUrl,
      networkPassphrase: NETWORK,
    });
  }
  async assertNetwork() {
    const n = await this.server.getNetwork();
    if (n.passphrase !== NETWORK || Number(n.protocolVersion) < 25)
      throw new Error("WRONG_NETWORK");
    if (this.signer && this.signer.networkPassphrase !== NETWORK)
      throw new Error("WRONG_NETWORK");
  }
  async transaction(
    method: string,
    args: object = {},
    source = this.signer?.publicKey ?? this.deployment.readSource,
  ) {
    await this.assertNetwork();
    const purchase = method === "create_direct_job" || method === "create_agent_job";
    const deadline = purchase ? (args as { quote?: Quote }).quote?.valid_until : undefined;
    if (purchase && (typeof deadline !== "bigint" || deadline <= 0n || deadline > BigInt(Number.MAX_SAFE_INTEGER)))
      throw new Error("QUOTE_INVALID");
    const builder = new TransactionBuilder(await this.server.getAccount(source), {
      fee: "1000",
      networkPassphrase: NETWORK,
    })
      .addOperation(
        new Contract(this.deployment.protocolId).call(
          method,
          ...this.abi.spec.funcArgsToScVals(method, args),
        ),
      );
    return (purchase ? builder.setTimebounds(0, Number(deadline)) : builder.setTimeout(180)).build();
  }
  async read<T>(method: string, args: object = {}): Promise<T> {
    if (!method.startsWith("get_")) throw new Error("READ_ONLY_METHOD");
    const sim = await this.server.simulateTransaction(
      await this.transaction(method, args),
    );
    if (rpc.Api.isSimulationRestore(sim))
      throw new Error("STORAGE_RESTORE_REQUIRED");
    if (!rpc.Api.isSimulationSuccess(sim))
      throw new Error(`CHAIN_READ_FAILED:${sim.error ?? "restore required"}`);
    return this.abi.spec.funcResToNative(method, sim.result!.retval) as T;
  }
  getConfig() {
    return this.read<Config>("get_config");
  }
  getCounters() {
    return this.read<Counters>("get_counters");
  }
  getAccounting() {
    return this.read<Accounting>("get_accounting");
  }
  getService(id: bigint) {
    return this.read<Service>("get_service", { id });
  }
  getProvider(address: string) {
    return this.read<Provider>("get_provider", { address });
  }
  getJob(id: bigint) {
    return this.read<Job>("get_job", { id });
  }
  getVault(id: bigint) {
    return this.read<Vault>("get_vault", { id });
  }
  getSnapshot(id: bigint, version: bigint) {
    return this.read<Snapshot>("get_snapshot", { id, version });
  }
  async verifyDeployment() {
    await this.assertNetwork();
    const c = await this.getConfig();
    if (
      c.asset !== SAC ||
      c.verifier !== this.deployment.verifierId ||
      c.treasury !== this.deployment.treasury ||
      c.fee_bps !== 200 ||
      hex(c.vk_hash) !== this.deployment.vkHash ||
      hex(c.domain) !== this.deployment.deploymentId
    )
      throw new Error("DEPLOYMENT_RESET_OR_MISMATCH");
    return c;
  }
  async ledger() {
    const l = await this.server.getLatestLedger();
    const res = await fetch(
      `${this.deployment.horizonUrl}/ledgers/${l.sequence}`,
      { signal: AbortSignal.timeout(15000) },
    );
    if (!res.ok) throw new Error("RPC_UNAVAILABLE");
    const data = (await res.json()) as { closed_at: string };
    return {
      sequence: l.sequence,
      timestamp: BigInt(Math.floor(Date.parse(data.closed_at) / 1000)),
    };
  }
  async quote(
    id: bigint,
    threshold: bigint,
  ): Promise<
    Quote & {
      expiresAt: bigint;
      fee: bigint;
      payout: bigint;
      asOfLedger: number;
    }
  > {
    await this.verifyDeployment();
    const service = await this.getService(id);
    if (!service.active || service.latest === 0n)
      throw new Error("SERVICE_INACTIVE");
    if (!service.terms.thresholds.includes(threshold))
      throw new Error("THRESHOLD_NOT_ALLOWED");
    const snapshot = await this.getSnapshot(id, service.latest),
      ledger = await this.ledger();
    const expiresAt = [
      ledger.timestamp + service.terms.timeout,
      snapshot.data.observed_at + service.terms.max_age,
    ].reduce((a, b) => (a < b ? a : b));
    if (expiresAt < ledger.timestamp + 30n) throw new Error("SNAPSHOT_TOO_OLD");
    const fee = (service.terms.price * 200n) / 10000n;
    return {
      service_id: id,
      snapshot_version: service.latest,
      root: snapshot.data.root,
      scope_tag: service.scope_tag,
      template_id: service.terms.template_id,
      threshold,
      price: service.terms.price,
      valid_until: ledger.timestamp + 120n,
      expiresAt,
      fee,
      payout: service.terms.price - fee,
      asOfLedger: ledger.sequence,
    };
  }
  async buildMutation(method: Mutation, args: object, source: string) {
    if (!MUTATIONS.includes(method)) throw new Error("METHOD_DENIED");
    await this.verifyDeployment();
    const tx = await this.transaction(method, args, source);
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationRestore(sim))
      throw new Error("STORAGE_RESTORE_REQUIRED");
    if (!rpc.Api.isSimulationSuccess(sim))
      throw new Error(
        `TX_SIMULATION_FAILED:${sim.error ?? "STORAGE_RESTORE_REQUIRED"}`,
      );
    return {
      transaction: rpc.assembleTransaction(tx, sim).build(),
      resourceFee: sim.minResourceFee,
    };
  }
  private async assertFreshPurchaseQuote(original: Quote, saved: boolean) {
    const unavailable = saved ? "SAVED_PURCHASE_RECHECK_UNAVAILABLE" : "QUOTE_RECHECK_UNAVAILABLE";
    const changed = saved ? "SAVED_PURCHASE_CHANGED" : "QUOTE_CHANGED_AFTER_SIGNING";
    const expired = saved ? "SAVED_PURCHASE_EXPIRED" : "QUOTE_EXPIRED_AFTER_SIGNING";
    let current: Awaited<ReturnType<BlindSignalClient["quote"]>>;
    try {
      current = await this.quote(original.service_id, original.threshold);
    } catch {
      throw new Error(unavailable);
    }
    if (
      current.service_id !== original.service_id ||
      current.snapshot_version !== original.snapshot_version ||
      hex(current.root) !== hex(original.root) ||
      hex(current.scope_tag) !== hex(original.scope_tag) ||
      current.template_id !== original.template_id ||
      current.threshold !== original.threshold ||
      current.price !== original.price
    ) throw new Error(changed);
    // quote() derives valid_until from the latest ledger. Reserve a ledger-close margin.
    if (current.valid_until - 120n + 20n >= original.valid_until)
      throw new Error(expired);
  }
  async signMutation(method: Mutation, args: object, onSigned?: (hash: string, signedXdr: string) => void | Promise<void>): Promise<{ hash: string; signedXdr: string }> {
    if (!this.signer) throw new Error("SIGNER_REQUIRED");
    const { transaction } = await this.buildMutation(
      method,
      args,
      this.signer.publicKey,
    );
    const signed = TransactionBuilder.fromXDR(
      await this.signer.signTransaction(transaction.toXDR()),
      NETWORK,
    ) as Transaction;
    if (hex(signed.hash()) !== hex(transaction.hash()))
      throw new Error("SIGNED_INTENT_CHANGED");
    const hash = hex(signed.hash());
    const signedXdr = signed.toXDR();
    if (method === "create_direct_job" || method === "create_agent_job") {
      const original = (args as { quote?: Quote }).quote;
      if (!original || typeof original.valid_until !== "bigint")
        throw new Error("QUOTE_INVALID");
      await onSigned?.(hash, signedXdr);
      await this.assertFreshPurchaseQuote(original, false);
    } else await onSigned?.(hash, signedXdr);
    return { hash, signedXdr };
  }
  async mutate<T>(
    method: Mutation,
    args: object,
    onSubmitted?: (hash: string, signedXdr: string) => void | Promise<void>,
  ): Promise<TxResult<T>> {
    const { hash, signedXdr } = await this.signMutation(method, args, onSubmitted);
    const signed = TransactionBuilder.fromXDR(signedXdr, NETWORK) as Transaction;
    const sent = await this.server.sendTransaction(signed);
    if (sent.status === "ERROR") throw new Error(`TX_REJECTED:${hash}`);
    for (let i = 0; i < 45; i++) {
      const result = await this.server.getTransaction(hash);
      if (result.status === "SUCCESS")
        return {
          hash,
          status: "SUCCESS",
          ledger: result.ledger,
          result: this.abi.spec.funcResToNative(
            method,
            result.returnValue!,
          ) as T,
        };
      if (result.status === "FAILED") throw new Error(`TX_FAILED:${hash}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
    return { hash, status: "PENDING" };
  }
  async recoverSigned<T>(method: Mutation, hash: string, signedXdr: string, source: string): Promise<TxResult<T>> {
    await this.verifyDeployment();
    if (!/^[a-f0-9]{64}$/.test(hash) || signedXdr.length > 65536) throw new Error("SAVED_TRANSACTION_INVALID");
    const signed = TransactionBuilder.fromXDR(signedXdr, NETWORK) as Transaction;
    if (hex(signed.hash()) !== hash || signed.source !== source) throw new Error("SAVED_TRANSACTION_MISMATCH");
    const op = signed.operations[0];
    if (signed.operations.length !== 1 || op.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract")
      throw new Error("SAVED_TRANSACTION_OPERATION_MISMATCH");
    const invocation = op.func.invokeContract;
    if (Address.fromScAddress(invocation.contractAddress).toString() !== this.deployment.protocolId || invocation.functionName.toString() !== method)
      throw new Error("SAVED_TRANSACTION_OPERATION_MISMATCH");
    let result = await this.server.getTransaction(hash);
    if (result.status === "FAILED") throw new Error(`TX_FAILED:${hash}`);
    if (result.status === "NOT_FOUND") {
      const maxTime = signed.timeBounds?.maxTime;
      if (!maxTime || BigInt(maxTime) === 0n)
        throw new Error("SAVED_TRANSACTION_UNBOUNDED");
      if ((await this.ledger()).timestamp + 20n >= BigInt(maxTime))
        throw new Error(method === "create_direct_job" || method === "create_agent_job"
          ? "SAVED_PURCHASE_EXPIRED" : "SAVED_TRANSACTION_EXPIRED");
      if (method === "create_direct_job" || method === "create_agent_job") {
        if (invocation.args.length !== 2 || (method === "create_direct_job" && scValToNative(invocation.args[0]) !== source))
          throw new Error("SAVED_TRANSACTION_OPERATION_MISMATCH");
        let original: Quote;
        try {
          original = scValToNative(invocation.args[1]) as Quote;
          if (typeof original.service_id !== "bigint" || typeof original.threshold !== "bigint" ||
              typeof original.snapshot_version !== "bigint" || typeof original.price !== "bigint" ||
              typeof original.valid_until !== "bigint" || !Number.isInteger(original.template_id) ||
              !(original.root instanceof Uint8Array) || original.root.length !== 32 ||
              !(original.scope_tag instanceof Uint8Array) || original.scope_tag.length !== 32 ||
              original.valid_until !== BigInt(maxTime)) throw new Error("INVALID");
        } catch {
          throw new Error("SAVED_TRANSACTION_OPERATION_MISMATCH");
        }
        await this.assertFreshPurchaseQuote(original, true);
      }
      const sent = await this.server.sendTransaction(signed);
      if (sent.status === "ERROR") throw new Error(`TX_REJECTED:${hash}`);
    }
    for (let i = 0; i < 45; i++) {
      result = await this.server.getTransaction(hash);
      if (result.status === "SUCCESS") return {
        hash,status:"SUCCESS",ledger:result.ledger,
        result:this.abi.spec.funcResToNative(method,result.returnValue!) as T,
      };
      if (result.status === "FAILED") throw new Error(`TX_FAILED:${hash}`);
      await new Promise(r => setTimeout(r,2000));
    }
    return {hash,status:"PENDING"};
  }
  async listServices(options: { template?: "inventory" | "revenue"; fresh?: boolean } = {}) {
    const c = await this.getCounters();
    if (c.services > 100n) throw new Error("SERVICE_LIST_LIMIT");
    const out: Service[] = [];
    const ledger = options.fresh ? await this.ledger() : null;
    for (let i = 1n; i <= c.services; i++) {
      const service = await this.getService(i);
      if (options.template && service.terms.template_id !== (options.template === "inventory" ? 1 : 2)) continue;
      if (ledger) {
        if (!service.active || !service.latest) continue;
        const snapshot = await this.getSnapshot(i, service.latest);
        if (snapshot.data.observed_at + service.terms.max_age < ledger.timestamp + 30n) continue;
      }
      out.push(service);
    }
    return out;
  }
  async waitForJob(
    id: bigint,
    options: { timeoutMs: number; signal?: AbortSignal },
  ) {
    const end = Date.now() + options.timeoutMs;
    while (Date.now() < end) {
      options.signal?.throwIfAborted();
      const j = await this.getJob(id);
      if (j.status !== 1) return j;
      await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error("JOB_WAIT_TIMEOUT");
  }
  createDirectJob(quote: Quote, onSubmitted?: (hash: string, signedXdr: string) => void | Promise<void>) {
    return this.mutate<bigint>(
      "create_direct_job",
      { buyer: this.signer?.publicKey, quote },
      onSubmitted,
    );
  }
  buildDirectJob(quote: Quote, buyer: string) {
    return this.buildMutation("create_direct_job", { buyer, quote }, buyer);
  }
  private signerAddress() {
    if (!this.signer) throw new Error("SIGNER_REQUIRED");
    return this.signer.publicKey;
  }
  registerProvider(metadataHash: Uint8Array, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("register_provider", { provider: this.signerAddress(), metadata_hash: metadataHash }, onSubmitted);
  }
  updateProvider(metadataHash: Uint8Array, active: boolean, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("update_provider", { provider: this.signerAddress(), metadata_hash: metadataHash, active }, onSubmitted);
  }
  createService(params: ServiceParams, onSubmitted?: SubmissionCallback) {
    return this.mutate<bigint>("create_service", { provider: this.signerAddress(), params }, onSubmitted);
  }
  updateServicePrice(id: bigint, price: bigint, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("update_service_price", { id, price }, onSubmitted);
  }
  setServiceActive(id: bigint, active: boolean, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("set_service_active", { id, active }, onSubmitted);
  }
  publishSnapshot(id: bigint, params: SnapshotParams, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("publish_snapshot", { id, params }, onSubmitted);
  }
  createVault(params: VaultParams, onSubmitted?: SubmissionCallback) {
    return this.mutate<bigint>("create_vault", { owner: this.signerAddress(), params }, onSubmitted);
  }
  depositVault(id: bigint, value: bigint, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("deposit_vault", { id, value }, onSubmitted);
  }
  revokeVault(id: bigint, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("revoke_vault", { id }, onSubmitted);
  }
  withdrawVault(id: bigint, value: bigint, onSubmitted?: SubmissionCallback) {
    return this.mutate<void>("withdraw_vault", { id, value }, onSubmitted);
  }
  createAgentJob(id: bigint, quote: Quote, onSubmitted?: (hash: string, signedXdr: string) => void | Promise<void>) {
    return this.mutate<bigint>("create_agent_job", { id, quote }, onSubmitted);
  }
  refundJob(id: bigint, onSubmitted?: (hash: string, signedXdr: string) => void | Promise<void>) {
    return this.mutate<void>("refund_job", { id }, onSubmitted);
  }
  settleJob(id: bigint, proof: Uint8Array, signals: Uint8Array[], onSubmitted?: (hash: string, signedXdr: string) => void | Promise<void>) {
    return this.mutate<void>("settle_job", { id, proof, signals }, onSubmitted);
  }
  settleJobBundle(id: bigint, bundle: PublicProofBundle, onSubmitted?: (hash: string, signedXdr: string) => void | Promise<void>) {
    if (bundle.vkHash !== this.deployment.vkHash) throw new Error("PROOF_VK_MISMATCH");
    if (bundle.signalsHex.length !== 8) throw new Error("PROOF_SIGNAL_COUNT");
    const proof = decodeHex(bundle.proofHex, 256);
    const signals = bundle.signalsHex.map((value) => decodeHex(value, 32));
    if (signals.some((signal) => BigInt(`0x${hex(signal)}`) >= BN254_FIELD))
      throw new Error("PROOF_SIGNAL_NONCANONICAL");
    return this.settleJob(id, proof, signals, onSubmitted);
  }
  async verifyReceipt(id: bigint, bundle?: PublicProofBundle) {
    await this.verifyDeployment();
    const job = await this.getJob(id);
    const chainTerminal = job.status === 2 || job.status === 3;
    let publicBundleVerified: boolean | null = null;
    if (bundle) {
      if (job.status !== 2 || !job.proof_digest || !job.job_tag || job.answer === null)
        throw new Error("JOB_NOT_SETTLED");
      if (bundle.vkHash !== this.deployment.vkHash)
        throw new Error("PROOF_VK_MISMATCH");
      const proof = decodeHex(bundle.proofHex, 256);
      if (bundle.signalsHex.length !== 8) throw new Error("PROOF_SIGNAL_COUNT");
      const signals = bundle.signalsHex.map((s) => decodeHex(s, 32));
      if (signals.some((s) => BigInt(`0x${hex(s)}`) >= BN254_FIELD))
        throw new Error("PROOF_SIGNAL_NONCANONICAL");
      const numberBytes = (n: bigint) => {
        if (n < 0n || n >= BN254_FIELD) throw new Error("PROOF_SIGNAL_NONCANONICAL");
        return n.toString(16).padStart(64, "0");
      };
      const expected = [
        numberBytes(job.answer ? 1n : 0n),
        hex(job.job_tag),
        hex(job.terms.snapshot.data.root),
        hex(job.terms.scope_tag),
        numberBytes(job.terms.snapshot.data.version),
        numberBytes(BigInt(job.terms.template_id)),
        numberBytes(job.terms.threshold),
        hex(job.context),
      ];
      if (signals.some((s, i) => hex(s) !== expected[i]))
        throw new Error("PROOF_SIGNALS_JOB_MISMATCH");
      const digestBytes = new Uint8Array(20 + proof.length + signals.length * 32);
      digestBytes.set(new TextEncoder().encode("BlindSignal/proof/v1"), 0);
      digestBytes.set(proof, 20);
      signals.forEach((s, i) => digestBytes.set(s, 20 + proof.length + i * 32));
      const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", digestBytes)));
      if (digest !== hex(job.proof_digest)) throw new Error("PROOF_DIGEST_MISMATCH");
      if (job.terms.verifier !== this.deployment.verifierId)
        throw new Error("PROOF_VERIFIER_MISMATCH");
      const tx = new TransactionBuilder(await this.server.getAccount(this.deployment.readSource), {
        fee: "1000", networkPassphrase: NETWORK,
      }).addOperation(new Contract(this.deployment.verifierId).call(
        "verify", nativeToScVal(proof, { type: "bytes" }),
        nativeToScVal(signals.map((s) => nativeToScVal(s, { type: "bytes" }))),
      )).setTimeout(60).build();
      const simulation = await this.server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationSuccess(simulation) || scValToNative(simulation.result!.retval) !== true)
        throw new Error("PROOF_VERIFIER_REJECTED");
      publicBundleVerified = true;
    }
    return {
      deployment: true,
      chainTerminal,
      proofVerifiedOnChain: job.status === 2,
      publicBundleVerified,
      job,
      limitations: [
        "Provider self-attested data",
        "Answers and settlement public",
        "Testnet single-operator ceremony",
      ],
    };
  }
  getReceipt(id: bigint) {
    return this.verifyReceipt(id);
  }
}
export function hex(b: Uint8Array) {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
