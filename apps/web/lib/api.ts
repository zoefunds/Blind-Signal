"use client";
import { useQuery } from "@tanstack/react-query";
export type Envelope<T> = {
  data: T;
  asOfLedger: number;
  stale: boolean;
  coverageGap: boolean;
  nextCursor?: number | null;
};
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === "string" && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers,
    signal: init.signal ?? AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new ApiError(
      res.status,
      body.error?.code ?? "NETWORK_ERROR",
      body.error?.message ??
        "Unable to reach the service. Check your connection and retry.",
    );
  return body;
}
export function useApi<T>(path: string | null, interval?: number, initialData?: T) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path!),
    enabled: !!path,
    refetchInterval: interval,
    retry: 1,
    staleTime: 10000,
    initialData,
  });
}
export const short = (s: string, n = 7) =>
  s.length > n * 2 ? `${s.slice(0, n)}…${s.slice(-n)}` : s;
export const money = (s: string | bigint) => {
  const n = BigInt(s);
  return `${n / 10000000n}.${(n % 10000000n).toString().padStart(7, "0").replace(/0+$/, "") || "00"}`;
};
export const time = (s: string | number) =>
  `${new Date(Number(s) * 1000).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}`;
export const explorer = (id: string, kind = "tx") =>
  `https://stellar.expert/explorer/testnet/${kind}/${id}`;
export type Bytes = { $bytes: string };
export type Metadata = {
  title: string;
  description: string;
  scope: { unit: string; sku?: string; period?: string; slots: string[] };
  provenance: string;
};
export type Service = {
  id: string;
  provider: string;
  active: boolean;
  latest: string;
  scope_tag: Bytes;
  metadata: Metadata | null;
  terms: {
    template_id: number;
    price: string;
    thresholds: string[];
    timeout: string;
    max_age: string;
    scope_hash: Bytes;
    metadata_hash: Bytes;
  };
  snapshot?: {
    registered_at: string;
    data: { observed_at: string; root: Bytes; version: string };
  } | null;
};
export type Job = {
  status: number;
  answer: boolean | null;
  context: Bytes;
  proof_digest: Bytes | null;
  terms: {
    id: string;
    service_id: string;
    buyer: string;
    provider: string;
    price: string;
    fee: string;
    payout: string;
    threshold: string;
    template_id: number;
    created_at: string;
    expires_at: string;
    funding: { tag: string; values: string[] };
    snapshot: { data: { version: string; root: Bytes } };
  };
};
export type Vault = {
  id: string;
  owner: string;
  agent: string;
  allowed: string[];
  available: string;
  pending: string;
  gross_cap: string;
  gross_reserved_ever: string;
  per_job_max: string;
  expires_at: string;
  revoked: boolean;
};
export function download(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
