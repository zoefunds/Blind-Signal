use soroban_sdk::{Address, BytesN, Vec, contracterror, contracttype};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    Exists = 2,
    Invalid = 3,
    Overflow = 4,
    Inactive = 5,
    StaleQuote = 6,
    SnapshotOld = 7,
    Threshold = 8,
    Terminal = 9,
    Expired = 10,
    RefundEarly = 11,
    Proof = 12,
    Inputs = 13,
    Revoked = 14,
    VaultExpired = 15,
    ServiceDenied = 16,
    PerJobLimit = 17,
    GrossCap = 18,
    Available = 19,
    Network = 20,
}
#[contracttype]
#[derive(Clone)]
pub enum Key {
    Config,
    Counters,
    Accounting,
    Provider(Address),
    Service(u64),
    Snapshot(u64, u64),
    Job(u64),
    Vault(u64),
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Config {
    pub domain: BytesN<32>,
    pub asset: Address,
    pub verifier: Address,
    pub vk_hash: BytesN<32>,
    pub treasury: Address,
    pub fee_bps: u32,
    pub schema: u32,
}
#[contracttype]
#[derive(Clone, Debug, Default)]
pub struct Counters {
    pub services: u64,
    pub jobs: u64,
    pub vaults: u64,
}
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Accounting {
    pub available: i128,
    pub pending: i128,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Provider {
    pub address: Address,
    pub metadata_hash: BytesN<32>,
    pub active: bool,
    pub created_at: u64,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct ServiceParams {
    pub template_id: u32,
    pub scope_hash: BytesN<32>,
    pub metadata_hash: BytesN<32>,
    pub thresholds: Vec<u64>,
    pub price: i128,
    pub max_age: u64,
    pub timeout: u64,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Service {
    pub id: u64,
    pub provider: Address,
    pub terms: ServiceParams,
    pub scope_tag: BytesN<32>,
    pub active: bool,
    pub latest: u64,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct SnapshotParams {
    pub version: u64,
    pub root: BytesN<32>,
    pub observed_at: u64,
    pub provenance_hash: BytesN<32>,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Snapshot {
    pub service_id: u64,
    pub data: SnapshotParams,
    pub registered_at: u64,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Quote {
    pub service_id: u64,
    pub snapshot_version: u64,
    pub root: BytesN<32>,
    pub scope_tag: BytesN<32>,
    pub template_id: u32,
    pub threshold: u64,
    pub price: i128,
    pub valid_until: u64,
}
#[contracttype]
#[derive(Clone, Debug)]
pub enum Funding {
    Direct(Address),
    Vault(u64, Address, Address),
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct JobTerms {
    pub id: u64,
    pub service_id: u64,
    pub snapshot: Snapshot,
    pub scope_tag: BytesN<32>,
    pub template_id: u32,
    pub circuit_version: u32,
    pub threshold: u64,
    pub provider: Address,
    pub buyer: Address,
    pub funding: Funding,
    pub price: i128,
    pub fee: i128,
    pub payout: i128,
    pub asset: Address,
    pub verifier: Address,
    pub treasury: Address,
    pub created_at: u64,
    pub expires_at: u64,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Job {
    pub terms: JobTerms,
    pub context: BytesN<32>,
    pub status: u32,
    pub answer: Option<bool>,
    pub proof_digest: Option<BytesN<32>>,
    pub job_tag: Option<BytesN<32>>,
    pub terminal_at: Option<u64>,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct VaultParams {
    pub agent: Address,
    pub allowed: Vec<u64>,
    pub per_job_max: i128,
    pub gross_cap: i128,
    pub expires_at: u64,
    pub deposit: i128,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Vault {
    pub id: u64,
    pub owner: Address,
    pub agent: Address,
    pub allowed: Vec<u64>,
    pub per_job_max: i128,
    pub gross_cap: i128,
    pub gross_reserved_ever: i128,
    pub available: i128,
    pub pending: i128,
    pub expires_at: u64,
    pub revoked: bool,
}
