#![no_std]
#[cfg(test)]
mod test;
mod types;
use soroban_sdk::{
    Address, Bytes, BytesN, Env, IntoVal, String, TryFromVal, Val, Vec, contract, contractclient,
    contractevent, contractimpl, panic_with_error, token, xdr::ToXdr,
};
pub use types::*;

const MAX_AMOUNT: i128 = 1_000_000_000_000_000;
const R: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0, 0, 1,
];
const TESTNET: [u8; 32] = [
    206, 224, 48, 45, 89, 132, 77, 50, 189, 202, 145, 92, 130, 3, 221, 68, 179, 63, 187, 126, 220,
    25, 5, 30, 163, 122, 190, 223, 40, 236, 212, 114,
];
const USDC: &str = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
#[contractclient(name = "VerifierClient")]
pub trait VerifierInterface {
    fn verify(e: Env, proof: BytesN<256>, signals: Vec<BytesN<32>>) -> bool;
    fn vk_hash(e: Env) -> BytesN<32>;
}
#[contractevent]
pub struct Changed {
    #[topic]
    pub kind: soroban_sdk::Symbol,
    #[topic]
    pub id: u64,
    pub schema: u32,
}
#[contractevent]
pub struct ProviderChanged {
    #[topic]
    pub address: Address,
    pub schema: u32,
}
fn emit(e: &Env, kind: &str, id: u64) {
    Changed {
        kind: soroban_sdk::Symbol::new(e, kind),
        id,
        schema: 1,
    }
    .publish(e);
}
fn require(e: &Env, condition: bool, error: Error) {
    if !condition {
        panic_with_error!(e, error);
    }
}
fn add(e: &Env, a: i128, b: i128) -> i128 {
    a.checked_add(b)
        .unwrap_or_else(|| panic_with_error!(e, Error::Overflow))
}
fn sub(e: &Env, a: i128, b: i128) -> i128 {
    let n = a
        .checked_sub(b)
        .unwrap_or_else(|| panic_with_error!(e, Error::Overflow));
    require(e, n >= 0, Error::Available);
    n
}
fn amount(e: &Env, n: i128) {
    require(e, n > 0 && n <= MAX_AMOUNT, Error::Invalid);
}
fn canonical(e: &Env, n: &BytesN<32>) {
    require(e, n.to_array() < R, Error::Inputs);
}
fn tag(e: &Env, hash: &BytesN<32>) -> BytesN<32> {
    let mut b = [0u8; 32];
    b[1..].copy_from_slice(&hash.to_array()[..31]);
    BytesN::from_array(e, &b)
}
fn field_u64(e: &Env, n: u64) -> BytesN<32> {
    let mut b = [0u8; 32];
    b[24..].copy_from_slice(&n.to_be_bytes());
    BytesN::from_array(e, &b)
}
fn touch(e: &Env) {
    e.storage().instance().extend_ttl(17280, 518400);
}
fn save<T: IntoVal<Env, Val>>(e: &Env, k: &Key, v: &T) {
    e.storage().persistent().set(k, v);
    e.storage().persistent().extend_ttl(k, 17280, 518400);
    touch(e);
}
fn load<T: TryFromVal<Env, Val>>(e: &Env, k: &Key) -> T {
    let value = e
        .storage()
        .persistent()
        .get(k)
        .unwrap_or_else(|| panic_with_error!(e, Error::NotFound));
    e.storage().persistent().extend_ttl(k, 17280, 518400);
    value
}
fn config(e: &Env) -> Config {
    e.storage().instance().get(&Key::Config).unwrap()
}
fn counters(e: &Env) -> Counters {
    e.storage().instance().get(&Key::Counters).unwrap()
}
fn accounting(e: &Env) -> Accounting {
    e.storage().instance().get(&Key::Accounting).unwrap()
}
fn set_accounting(e: &Env, a: &Accounting) {
    require(e, a.available >= 0 && a.pending >= 0, Error::Invalid);
    e.storage().instance().set(&Key::Accounting, a);
}
fn transfer(e: &Env, from: &Address, to: &Address, n: i128) {
    token::TokenClient::new(e, &config(e).asset).transfer(from, to, &n);
}
fn next(e: &Env, kind: u32) -> u64 {
    let mut c = counters(e);
    let target = match kind {
        0 => &mut c.services,
        1 => &mut c.jobs,
        _ => &mut c.vaults,
    };
    *target = target
        .checked_add(1)
        .unwrap_or_else(|| panic_with_error!(e, Error::Overflow));
    let id = *target;
    e.storage().instance().set(&Key::Counters, &c);
    id
}
fn reserve_job(e: &Env, q: Quote, buyer: Address, funding: Funding) -> Job {
    let s: Service = load(e, &Key::Service(q.service_id));
    let p: Provider = load(e, &Key::Provider(s.provider.clone()));
    require(e, s.active && p.active, Error::Inactive);
    let now = e.ledger().timestamp();
    require(
        e,
        q.valid_until >= now && q.valid_until <= now.checked_add(300).unwrap(),
        Error::StaleQuote,
    );
    require(
        e,
        s.latest > 0
            && q.snapshot_version == s.latest
            && q.price == s.terms.price
            && q.scope_tag == s.scope_tag
            && q.template_id == s.terms.template_id,
        Error::StaleQuote,
    );
    require(
        e,
        s.terms.thresholds.contains(&q.threshold),
        Error::Threshold,
    );
    let snap: Snapshot = load(e, &Key::Snapshot(s.id, s.latest));
    require(e, q.root == snap.data.root, Error::StaleQuote);
    let fresh_until = snap
        .data
        .observed_at
        .checked_add(s.terms.max_age)
        .unwrap_or_else(|| panic_with_error!(e, Error::Overflow));
    let expires_at = core::cmp::min(now.checked_add(s.terms.timeout).unwrap(), fresh_until);
    require(
        e,
        expires_at >= now.checked_add(30).unwrap(),
        Error::SnapshotOld,
    );
    let c = config(e);
    let fee = q.price.checked_mul(c.fee_bps as i128).unwrap() / 10000;
    let terms = JobTerms {
        id: next(e, 1),
        service_id: s.id,
        snapshot: snap,
        scope_tag: s.scope_tag,
        template_id: s.terms.template_id,
        circuit_version: 1,
        threshold: q.threshold,
        provider: s.provider,
        buyer,
        funding,
        price: q.price,
        fee,
        payout: q.price - fee,
        asset: c.asset.clone(),
        verifier: c.verifier.clone(),
        treasury: c.treasury.clone(),
        created_at: now,
        expires_at,
    };
    let digest: BytesN<32> = e
        .crypto()
        .sha256(
            &(
                String::from_str(e, "BlindSignal/job/v1"),
                e.ledger().network_id(),
                c,
                e.current_contract_address(),
                terms.clone(),
            )
                .to_xdr(e),
        )
        .into();
    let job = Job {
        terms,
        context: tag(e, &digest),
        status: 1,
        answer: None,
        proof_digest: None,
        job_tag: None,
        terminal_at: None,
    };
    save(e, &Key::Job(job.terms.id), &job);
    let mut a = accounting(e);
    a.pending = add(e, a.pending, job.terms.price);
    set_accounting(e, &a);
    emit(e, "job_funded", job.terms.id);
    job
}

#[contract]
pub struct Protocol;
#[contractimpl]
impl Protocol {
    pub fn __constructor(
        e: Env,
        domain: BytesN<32>,
        verifier: Address,
        vk_hash: BytesN<32>,
        treasury: Address,
    ) {
        require(
            &e,
            e.ledger().network_id().to_array() == TESTNET,
            Error::Network,
        );
        require(
            &e,
            VerifierClient::new(&e, &verifier).vk_hash() == vk_hash,
            Error::Proof,
        );
        let asset = Address::from_str(&e, USDC);
        require(
            &e,
            token::TokenClient::new(&e, &asset).decimals() == 7,
            Error::Invalid,
        );
        e.storage().instance().set(
            &Key::Config,
            &Config {
                domain,
                asset,
                verifier,
                vk_hash,
                treasury,
                fee_bps: 200,
                schema: 1,
            },
        );
        e.storage()
            .instance()
            .set(&Key::Counters, &Counters::default());
        e.storage()
            .instance()
            .set(&Key::Accounting, &Accounting::default());
        touch(&e);
    }
    pub fn get_config(e: Env) -> Config {
        config(&e)
    }
    pub fn get_counters(e: Env) -> Counters {
        counters(&e)
    }
    pub fn get_accounting(e: Env) -> Accounting {
        accounting(&e)
    }
    pub fn get_provider(e: Env, address: Address) -> Provider {
        load(&e, &Key::Provider(address))
    }
    pub fn get_service(e: Env, id: u64) -> Service {
        load(&e, &Key::Service(id))
    }
    pub fn get_snapshot(e: Env, id: u64, version: u64) -> Snapshot {
        load(&e, &Key::Snapshot(id, version))
    }
    pub fn get_job(e: Env, id: u64) -> Job {
        load(&e, &Key::Job(id))
    }
    pub fn get_vault(e: Env, id: u64) -> Vault {
        load(&e, &Key::Vault(id))
    }

    pub fn register_provider(e: Env, provider: Address, metadata_hash: BytesN<32>) {
        provider.require_auth();
        let k = Key::Provider(provider.clone());
        require(&e, !e.storage().persistent().has(&k), Error::Exists);
        save(
            &e,
            &k,
            &Provider {
                address: provider.clone(),
                metadata_hash,
                active: true,
                created_at: e.ledger().timestamp(),
            },
        );
        ProviderChanged {
            address: provider,
            schema: 1,
        }
        .publish(&e);
    }
    pub fn update_provider(e: Env, provider: Address, metadata_hash: BytesN<32>, active: bool) {
        provider.require_auth();
        let mut p: Provider = load(&e, &Key::Provider(provider.clone()));
        p.metadata_hash = metadata_hash;
        p.active = active;
        save(&e, &Key::Provider(provider.clone()), &p);
        ProviderChanged {
            address: provider,
            schema: 1,
        }
        .publish(&e);
    }
    pub fn create_service(e: Env, provider: Address, params: ServiceParams) -> u64 {
        provider.require_auth();
        let p: Provider = load(&e, &Key::Provider(provider.clone()));
        require(&e, p.active, Error::Inactive);
        amount(&e, params.price);
        require(
            &e,
            (params.template_id == 1 || params.template_id == 2)
                && params.timeout >= 30
                && params.timeout <= 86400
                && params.max_age >= params.timeout
                && params.max_age <= 2592000,
            Error::Invalid,
        );
        require(
            &e,
            !params.thresholds.is_empty() && params.thresholds.len() <= 8,
            Error::Invalid,
        );
        let mut previous = 0;
        for t in params.thresholds.iter() {
            require(&e, t > previous && t < (1u64 << 36), Error::Threshold);
            previous = t;
        }
        let id = next(&e, 0);
        let s = Service {
            id,
            provider,
            scope_tag: tag(&e, &params.scope_hash),
            terms: params,
            active: true,
            latest: 0,
        };
        save(&e, &Key::Service(id), &s);
        emit(&e, "service", id);
        id
    }
    pub fn update_service_price(e: Env, id: u64, price: i128) {
        amount(&e, price);
        let mut s: Service = load(&e, &Key::Service(id));
        s.provider.require_auth();
        s.terms.price = price;
        save(&e, &Key::Service(id), &s);
        emit(&e, "price", id);
    }
    pub fn set_service_active(e: Env, id: u64, active: bool) {
        let mut s: Service = load(&e, &Key::Service(id));
        s.provider.require_auth();
        s.active = active;
        save(&e, &Key::Service(id), &s);
        emit(&e, "active", id);
    }
    pub fn publish_snapshot(e: Env, id: u64, params: SnapshotParams) {
        let mut s: Service = load(&e, &Key::Service(id));
        s.provider.require_auth();
        canonical(&e, &params.root);
        require(
            &e,
            params.version == s.latest.checked_add(1).unwrap()
                && params.observed_at <= e.ledger().timestamp()
                && params.observed_at > 0,
            Error::Invalid,
        );
        require(
            &e,
            !e.storage()
                .persistent()
                .has(&Key::Snapshot(id, params.version)),
            Error::Exists,
        );
        s.latest = params.version;
        let snap = Snapshot {
            service_id: id,
            data: params,
            registered_at: e.ledger().timestamp(),
        };
        save(&e, &Key::Snapshot(id, s.latest), &snap);
        save(&e, &Key::Service(id), &s);
        emit(&e, "snapshot", id);
    }
    pub fn create_direct_job(e: Env, buyer: Address, quote: Quote) -> u64 {
        buyer.require_auth();
        let job = reserve_job(&e, quote, buyer.clone(), Funding::Direct(buyer.clone()));
        transfer(&e, &buyer, &e.current_contract_address(), job.terms.price);
        job.terms.id
    }
    pub fn create_vault(e: Env, owner: Address, params: VaultParams) -> u64 {
        owner.require_auth();
        amount(&e, params.per_job_max);
        amount(&e, params.gross_cap);
        require(
            &e,
            owner != params.agent
                && params.per_job_max <= params.gross_cap
                && params.expires_at > e.ledger().timestamp()
                && params.expires_at <= e.ledger().timestamp().checked_add(2592000).unwrap()
                && params.deposit >= 0
                && params.deposit <= MAX_AMOUNT,
            Error::Invalid,
        );
        require(
            &e,
            !params.allowed.is_empty() && params.allowed.len() <= 8,
            Error::Invalid,
        );
        let mut previous = 0;
        for id in params.allowed.iter() {
            require(&e, id > previous, Error::Invalid);
            let _: Service = load(&e, &Key::Service(id));
            previous = id;
        }
        let id = next(&e, 2);
        let v = Vault {
            id,
            owner: owner.clone(),
            agent: params.agent,
            allowed: params.allowed,
            per_job_max: params.per_job_max,
            gross_cap: params.gross_cap,
            gross_reserved_ever: 0,
            available: params.deposit,
            pending: 0,
            expires_at: params.expires_at,
            revoked: false,
        };
        save(&e, &Key::Vault(id), &v);
        let mut a = accounting(&e);
        a.available = add(&e, a.available, params.deposit);
        set_accounting(&e, &a);
        if params.deposit > 0 {
            transfer(&e, &owner, &e.current_contract_address(), params.deposit);
        }
        emit(&e, "vault", id);
        id
    }
    pub fn deposit_vault(e: Env, id: u64, value: i128) {
        amount(&e, value);
        let mut v: Vault = load(&e, &Key::Vault(id));
        v.owner.require_auth();
        v.available = add(&e, v.available, value);
        save(&e, &Key::Vault(id), &v);
        let mut a = accounting(&e);
        a.available = add(&e, a.available, value);
        set_accounting(&e, &a);
        transfer(&e, &v.owner, &e.current_contract_address(), value);
        emit(&e, "deposit", id);
    }
    pub fn withdraw_vault(e: Env, id: u64, value: i128) {
        amount(&e, value);
        let mut v: Vault = load(&e, &Key::Vault(id));
        v.owner.require_auth();
        v.available = sub(&e, v.available, value);
        save(&e, &Key::Vault(id), &v);
        let mut a = accounting(&e);
        a.available = sub(&e, a.available, value);
        set_accounting(&e, &a);
        transfer(&e, &e.current_contract_address(), &v.owner, value);
        emit(&e, "withdraw", id);
    }
    pub fn revoke_vault(e: Env, id: u64) {
        let mut v: Vault = load(&e, &Key::Vault(id));
        v.owner.require_auth();
        v.revoked = true;
        save(&e, &Key::Vault(id), &v);
        emit(&e, "revoke", id);
    }
    pub fn create_agent_job(e: Env, id: u64, quote: Quote) -> u64 {
        let mut v: Vault = load(&e, &Key::Vault(id));
        v.agent.require_auth();
        require(&e, !v.revoked, Error::Revoked);
        require(
            &e,
            e.ledger().timestamp() < v.expires_at,
            Error::VaultExpired,
        );
        require(
            &e,
            v.allowed.contains(&quote.service_id),
            Error::ServiceDenied,
        );
        amount(&e, quote.price);
        require(&e, quote.price <= v.per_job_max, Error::PerJobLimit);
        let gross = add(&e, v.gross_reserved_ever, quote.price);
        require(&e, gross <= v.gross_cap, Error::GrossCap);
        v.available = sub(&e, v.available, quote.price);
        v.pending = add(&e, v.pending, quote.price);
        v.gross_reserved_ever = gross;
        let mut a = accounting(&e);
        a.available = sub(&e, a.available, quote.price);
        set_accounting(&e, &a);
        save(&e, &Key::Vault(id), &v);
        let job = reserve_job(
            &e,
            quote,
            v.owner.clone(),
            Funding::Vault(id, v.owner, v.agent),
        );
        emit(&e, "reserve", id);
        job.terms.id
    }
    pub fn settle_job(e: Env, id: u64, proof: BytesN<256>, signals: Vec<BytesN<32>>) {
        let mut job: Job = load(&e, &Key::Job(id));
        require(&e, job.status == 1, Error::Terminal);
        job.terms.provider.require_auth();
        require(
            &e,
            e.ledger().timestamp() < job.terms.expires_at,
            Error::Expired,
        );
        require(&e, signals.len() == 8, Error::Inputs);
        for s in signals.iter() {
            canonical(&e, &s);
        }
        let answer = signals.get(0).unwrap().to_array();
        require(
            &e,
            answer[..31].iter().all(|x| *x == 0) && answer[31] <= 1,
            Error::Inputs,
        );
        require(
            &e,
            signals.get(2).unwrap() == job.terms.snapshot.data.root
                && signals.get(3).unwrap() == job.terms.scope_tag
                && signals.get(4).unwrap() == field_u64(&e, job.terms.snapshot.data.version)
                && signals.get(5).unwrap() == field_u64(&e, job.terms.template_id as u64)
                && signals.get(6).unwrap() == field_u64(&e, job.terms.threshold)
                && signals.get(7).unwrap() == job.context,
            Error::Inputs,
        );
        require(
            &e,
            VerifierClient::new(&e, &job.terms.verifier).verify(&proof, &signals),
            Error::Proof,
        );
        job.status = 2;
        job.answer = Some(answer[31] == 1);
        job.job_tag = signals.get(1);
        job.terminal_at = Some(e.ledger().timestamp());
        let mut encoded = Bytes::from_slice(&e, b"BlindSignal/proof/v1");
        encoded.append(&proof.into());
        for s in signals.iter() {
            encoded.append(&s.into());
        }
        job.proof_digest = Some(e.crypto().sha256(&encoded).into());
        save(&e, &Key::Job(id), &job);
        let mut a = accounting(&e);
        a.pending = sub(&e, a.pending, job.terms.price);
        set_accounting(&e, &a);
        if let Funding::Vault(vid, _, _) = job.terms.funding {
            let mut v: Vault = load(&e, &Key::Vault(vid));
            v.pending = sub(&e, v.pending, job.terms.price);
            save(&e, &Key::Vault(vid), &v);
        }
        transfer(
            &e,
            &e.current_contract_address(),
            &job.terms.provider,
            job.terms.payout,
        );
        if job.terms.fee > 0 {
            transfer(
                &e,
                &e.current_contract_address(),
                &job.terms.treasury,
                job.terms.fee,
            );
        }
        emit(&e, "settled", id);
    }
    pub fn refund_job(e: Env, id: u64) {
        let mut job: Job = load(&e, &Key::Job(id));
        require(&e, job.status == 1, Error::Terminal);
        require(
            &e,
            e.ledger().timestamp() >= job.terms.expires_at,
            Error::RefundEarly,
        );
        job.status = 3;
        job.terminal_at = Some(e.ledger().timestamp());
        save(&e, &Key::Job(id), &job);
        let mut a = accounting(&e);
        a.pending = sub(&e, a.pending, job.terms.price);
        match job.terms.funding {
            Funding::Direct(ref buyer) => {
                transfer(&e, &e.current_contract_address(), buyer, job.terms.price)
            }
            Funding::Vault(vid, _, _) => {
                let mut v: Vault = load(&e, &Key::Vault(vid));
                v.pending = sub(&e, v.pending, job.terms.price);
                v.available = add(&e, v.available, job.terms.price);
                a.available = add(&e, a.available, job.terms.price);
                save(&e, &Key::Vault(vid), &v);
            }
        }
        set_accounting(&e, &a);
        emit(&e, "refunded", id);
    }
}
