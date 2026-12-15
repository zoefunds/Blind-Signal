import {Address} from '@stellar/stellar-sdk';

    /**
 * Event: Changed
 */
export interface ChangedEvent {
  name: "Changed";
  data: {
    kind: string;
    id: bigint;
    schema?: number;
  };
}

/**
 * Event: ProviderChanged
 */
export interface ProviderChangedEvent {
  name: "ProviderChanged";
  data: {
    address: string;
    schema?: number;
  };
}

/**
 * Struct: Job
 */
export interface Job {
  answer: boolean | null;
  context: Uint8Array;
  job_tag: Uint8Array | null;
  proof_digest: Uint8Array | null;
  status: number;
  terminal_at: bigint | null;
  terms: JobTerms;
}

/**
 * Error Enum: Error
 */
export const Error = {
  1 : { message: "NotFound" },
  2 : { message: "Exists" },
  3 : { message: "Invalid" },
  4 : { message: "Overflow" },
  5 : { message: "Inactive" },
  6 : { message: "StaleQuote" },
  7 : { message: "SnapshotOld" },
  8 : { message: "Threshold" },
  9 : { message: "Terminal" },
  10 : { message: "Expired" },
  11 : { message: "RefundEarly" },
  12 : { message: "Proof" },
  13 : { message: "Inputs" },
  14 : { message: "Revoked" },
  15 : { message: "VaultExpired" },
  16 : { message: "ServiceDenied" },
  17 : { message: "PerJobLimit" },
  18 : { message: "GrossCap" },
  19 : { message: "Available" },
  20 : { message: "Network" }
}

/**
 * Struct: Quote
 */
export interface Quote {
  price: bigint;
  root: Uint8Array;
  scope_tag: Uint8Array;
  service_id: bigint;
  snapshot_version: bigint;
  template_id: number;
  threshold: bigint;
  valid_until: bigint;
}

/**
 * Struct: Vault
 */
export interface Vault {
  agent: string;
  allowed: Array<bigint>;
  available: bigint;
  expires_at: bigint;
  gross_cap: bigint;
  gross_reserved_ever: bigint;
  id: bigint;
  owner: string;
  pending: bigint;
  per_job_max: bigint;
  revoked: boolean;
}

/**
 * Struct: Config
 */
export interface Config {
  asset: string;
  domain: Uint8Array;
  fee_bps: number;
  schema: number;
  treasury: string;
  verifier: string;
  vk_hash: Uint8Array;
}

/**
 * Union: Funding
 */
 export type Funding =
  { tag: "Direct"; values: readonly [string] } |
  { tag: "Vault"; values: readonly [bigint, string, string] };

/**
 * Struct: Service
 */
export interface Service {
  active: boolean;
  id: bigint;
  latest: bigint;
  provider: string;
  scope_tag: Uint8Array;
  terms: ServiceParams;
}

/**
 * Struct: Counters
 */
export interface Counters {
  jobs: bigint;
  services: bigint;
  vaults: bigint;
}

/**
 * Struct: JobTerms
 */
export interface JobTerms {
  asset: string;
  buyer: string;
  circuit_version: number;
  created_at: bigint;
  expires_at: bigint;
  fee: bigint;
  funding: Funding;
  id: bigint;
  payout: bigint;
  price: bigint;
  provider: string;
  scope_tag: Uint8Array;
  service_id: bigint;
  snapshot: Snapshot;
  template_id: number;
  threshold: bigint;
  treasury: string;
  verifier: string;
}

/**
 * Struct: Provider
 */
export interface Provider {
  active: boolean;
  address: string;
  created_at: bigint;
  metadata_hash: Uint8Array;
}

/**
 * Struct: Snapshot
 */
export interface Snapshot {
  data: SnapshotParams;
  registered_at: bigint;
  service_id: bigint;
}

/**
 * Struct: Accounting
 */
export interface Accounting {
  available: bigint;
  pending: bigint;
}

/**
 * Struct: VaultParams
 */
export interface VaultParams {
  agent: string;
  allowed: Array<bigint>;
  deposit: bigint;
  expires_at: bigint;
  gross_cap: bigint;
  per_job_max: bigint;
}

/**
 * Struct: ServiceParams
 */
export interface ServiceParams {
  max_age: bigint;
  metadata_hash: Uint8Array;
  price: bigint;
  scope_hash: Uint8Array;
  template_id: number;
  thresholds: Array<bigint>;
  timeout: bigint;
}

/**
 * Struct: SnapshotParams
 */
export interface SnapshotParams {
  observed_at: bigint;
  provenance_hash: Uint8Array;
  root: Uint8Array;
  version: bigint;
}
    export type ContractEvent = ChangedEvent | ProviderChangedEvent;
    