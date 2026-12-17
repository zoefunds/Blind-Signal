import { Asset, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import manifest from "../../../deployments/testnet.json";

export type SavedTrustline = { hash: string; signedXdr: string | null; stage: "SIGNED" | "PENDING" };

export function isHorizonNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as {name?: unknown; message?: unknown; response?: {status?: unknown}};
  return value.name === "NotFoundError" || value.response?.status === 404 || value.message === "Not Found";
}

export function isHorizonBadSequence(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const response = (error as {response?: {status?: unknown; data?: {extras?: {result_codes?: {transaction?: unknown}}}}}).response;
  return response?.status === 400 && response.data?.extras?.result_codes?.transaction === "tx_bad_seq";
}

export function sequenceConsumed(current: string, signed: string): boolean {
  if (!/^\d+$/.test(current) || !/^\d+$/.test(signed)) throw new Error("Invalid account sequence");
  return BigInt(current) >= BigInt(signed);
}

export function savedTrustline(raw: string | null): SavedTrustline | null {
  if (!raw) return null;
  if (/^[a-f0-9]{64}$/.test(raw)) return { hash: raw, signedXdr: null, stage: "PENDING" };
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (typeof value.hash !== "string" || !/^[a-f0-9]{64}$/.test(value.hash)) return null;
    return {
      hash: value.hash,
      signedXdr: typeof value.signedXdr === "string" && value.signedXdr.length <= 65536
        ? value.signedXdr : null,
      stage: value.stage === "SIGNED" && typeof value.signedXdr === "string" ? "SIGNED" : "PENDING",
    };
  } catch {
    return null;
  }
}

export function verifiedTrustlineEnvelope(xdr: string, hash: string, address: string): Transaction {
  if (!xdr || xdr.length > 65536 || !/^[a-f0-9]{64}$/.test(hash))
    throw new Error("Saved trustline transaction is invalid");
  const tx = TransactionBuilder.fromXDR(xdr, manifest.networkPassphrase);
  if (!("operations" in tx) || !("source" in tx) || tx.source !== address || tx.operations.length !== 1)
    throw new Error("Saved trustline transaction does not match this account");
  const operation = tx.operations[0];
  if (operation.type !== "changeTrust" || !(operation.line instanceof Asset) ||
      operation.line.getCode() !== "USDC" || operation.line.getIssuer() !== manifest.asset.issuer ||
      (operation.source && operation.source !== address))
    throw new Error("Saved transaction is not the official Testnet USDC trustline");
  const actual = Array.from(tx.hash(), byte => byte.toString(16).padStart(2, "0")).join("");
  if (actual !== hash || tx.signatures.length === 0)
    throw new Error("Saved signed trustline hash does not match");
  return tx as Transaction;
}
