extern crate std;
use super::*;
use blindsignal_verifier::Verifier;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    vec,
};

// Explicit isolated constructor metadata stub; all test transfers use host SAC.
#[contract]
struct MetadataOnlyToken;
#[contractimpl]
impl MetadataOnlyToken { pub fn decimals() -> u32 { 7 } }

struct Harness {
    e: Env,
    id: Address,
    asset: Address,
    owner: Address,
    provider: Address,
    agent: Address,
    treasury: Address,
}
impl Harness {
    fn new() -> Self {
        let e = Env::default();
        e.ledger().with_mut(|l| {
            l.timestamp = 1000;
            l.network_id = TESTNET;
        });
        let owner = Address::generate(&e);
        let provider = Address::generate(&e);
        let agent = Address::generate(&e);
        let treasury = Address::generate(&e);
        let admin = Address::generate(&e);
        let asset = e
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        let verifier = e.register(Verifier, ());
        // Isolated host state tests use the real test-host SAC at its generated address.
        // Constructor's official hard-coded asset/network is tested by actual Testnet deployment.
        e.register_at(&Address::from_str(&e, USDC), MetadataOnlyToken, ());
        let id = e.register(Protocol, (BytesN::from_array(&e, &[1;32]), verifier.clone(), VerifierClient::new(&e,&verifier).vk_hash(), treasury.clone()));
        e.as_contract(&id, || {
            e.storage().instance().set(
                &Key::Config,
                &Config {
                    domain: BytesN::from_array(&e, &[1; 32]),
                    asset: asset.clone(),
                    verifier: verifier.clone(),
                    vk_hash: VerifierClient::new(&e, &verifier).vk_hash(),
                    treasury: treasury.clone(),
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
        });
        let h = Self {
            e,
            id,
            asset,
            owner,
            provider,
            agent,
            treasury,
        };
        h.e.mock_auths(&[MockAuth {
            address: &admin,
            invoke: &MockAuthInvoke {
                contract: &h.asset,
                fn_name: "mint",
                args: (h.owner.clone(), 100_000_000i128).into_val(&h.e),
                sub_invokes: &[],
            },
        }]);
        token::StellarAssetClient::new(&h.e, &h.asset).mint(&h.owner, &100_000_000);
        h.e.mock_auths(&[]);
        h
    }
    fn client(&self) -> ProtocolClient<'_> {
        ProtocolClient::new(&self.e, &self.id)
    }
    fn hash(&self) -> BytesN<32> {
        BytesN::from_array(&self.e, &[5; 32])
    }
    fn auth(&self, actor: &Address, name: &str, args: Vec<Val>, deposit: Option<i128>) {
        let sub = deposit.map(|n| MockAuthInvoke {
            contract: &self.asset,
            fn_name: "transfer",
            args: (actor.clone(), self.id.clone(), n).into_val(&self.e),
            sub_invokes: &[],
        });
        let nested = match sub.as_ref() {
            Some(v) => std::slice::from_ref(v),
            None => &[],
        };
        self.e.mock_auths(&[MockAuth {
            address: actor,
            invoke: &MockAuthInvoke {
                contract: &self.id,
                fn_name: name,
                args,
                sub_invokes: nested,
            },
        }]);
    }
    fn service(&self) -> u64 {
        self.auth(
            &self.provider,
            "register_provider",
            (self.provider.clone(), self.hash()).into_val(&self.e),
            None,
        );
        self.client()
            .register_provider(&self.provider, &self.hash());
        let p = ServiceParams {
            template_id: 1,
            scope_hash: self.hash(),
            metadata_hash: self.hash(),
            thresholds: vec![&self.e, 100, 500, 1000],
            price: 5_000_000,
            max_age: 3600,
            timeout: 60,
        };
        self.auth(
            &self.provider,
            "create_service",
            (self.provider.clone(), p.clone()).into_val(&self.e),
            None,
        );
        let id = self.client().create_service(&self.provider, &p);
        let snap = SnapshotParams {
            version: 1,
            root: self.hash(),
            observed_at: 1000,
            provenance_hash: self.hash(),
        };
        self.auth(
            &self.provider,
            "publish_snapshot",
            (id, snap.clone()).into_val(&self.e),
            None,
        );
        self.client().publish_snapshot(&id, &snap);
        id
    }
    fn quote(&self, id: u64) -> Quote {
        let s = self.client().get_service(&id);
        Quote {
            service_id: id,
            snapshot_version: 1,
            root: self.hash(),
            scope_tag: s.scope_tag,
            template_id: 1,
            threshold: 500,
            price: 5_000_000,
            valid_until: self.e.ledger().timestamp() + 120,
        }
    }
    fn buy(&self, q: &Quote) -> u64 {
        self.auth(
            &self.owner,
            "create_direct_job",
            (self.owner.clone(), q.clone()).into_val(&self.e),
            Some(q.price),
        );
        self.client().create_direct_job(&self.owner, q)
    }
    fn vault(&self, sid: u64, cap: i128) -> u64 {
        let p = VaultParams {
            agent: self.agent.clone(),
            allowed: vec![&self.e, sid],
            per_job_max: 5_000_000,
            gross_cap: cap,
            expires_at: 2000,
            deposit: 20_000_000,
        };
        self.auth(
            &self.owner,
            "create_vault",
            (self.owner.clone(), p.clone()).into_val(&self.e),
            Some(p.deposit),
        );
        self.client().create_vault(&self.owner, &p)
    }
    fn invariant(&self) {
        let a = self.client().get_accounting();
        let b = token::TokenClient::new(&self.e, &self.asset).balance(&self.id);
        assert_eq!(b, a.available + a.pending);
        assert!(a.available >= 0 && a.pending >= 0);
    }
}
#[test]
fn direct_auth_expiry_full_refund_and_no_replay() {
    let h = Harness::new();
    let sid = h.service();
    let q = h.quote(sid);
    h.e.mock_auths(&[]);
    assert!(h.client().try_create_direct_job(&h.owner, &q).is_err());
    h.invariant();
    let jid = h.buy(&q);
    h.invariant();
    let job = h.client().get_job(&jid);
    assert_eq!(job.terms.fee, 100_000);
    assert_eq!(job.terms.payout, 4_900_000);
    h.e.mock_auths(&[]);
    assert_eq!(
        h.client().try_refund_job(&jid),
        Err(Ok(Error::RefundEarly.into()))
    );
    h.e.ledger().with_mut(|l| l.timestamp = 1060);
    h.client().refund_job(&jid);
    h.invariant();
    assert_eq!(h.client().get_job(&jid).status, 3);
    assert_eq!(
        token::TokenClient::new(&h.e, &h.asset).balance(&h.owner),
        100_000_000
    );
    assert_eq!(
        h.client().try_refund_job(&jid),
        Err(Ok(Error::Terminal.into()))
    );
}
#[test]
fn vault_refund_preserves_gross_cap_revocation_and_owner_recovery() {
    let h = Harness::new();
    let sid = h.service();
    let vid = h.vault(sid, 5_000_000);
    let q = h.quote(sid);
    h.auth(
        &h.agent,
        "create_agent_job",
        (vid, q.clone()).into_val(&h.e),
        None,
    );
    let jid = h.client().create_agent_job(&vid, &q);
    h.invariant();
    h.e.ledger().with_mut(|l| l.timestamp = 1060);
    h.e.mock_auths(&[]);
    h.client().refund_job(&jid);
    h.invariant();
    let v = h.client().get_vault(&vid);
    assert_eq!(v.available, 20_000_000);
    assert_eq!(v.gross_reserved_ever, 5_000_000);
    assert_eq!(v.pending, 0);
    let q = h.quote(sid);
    h.auth(
        &h.agent,
        "create_agent_job",
        (vid, q.clone()).into_val(&h.e),
        None,
    );
    assert_eq!(
        h.client().try_create_agent_job(&vid, &q),
        Err(Ok(Error::GrossCap.into()))
    );
    h.invariant();
    h.auth(
        &h.agent,
        "withdraw_vault",
        (vid, 1i128).into_val(&h.e),
        None,
    );
    assert!(h.client().try_withdraw_vault(&vid, &1).is_err());
    h.auth(&h.owner, "revoke_vault", (vid,).into_val(&h.e), None);
    h.client().revoke_vault(&vid);
    h.auth(
        &h.agent,
        "create_agent_job",
        (vid, q.clone()).into_val(&h.e),
        None,
    );
    assert_eq!(
        h.client().try_create_agent_job(&vid, &q),
        Err(Ok(Error::Revoked.into()))
    );
    h.auth(
        &h.owner,
        "withdraw_vault",
        (vid, 20_000_000i128).into_val(&h.e),
        None,
    );
    h.client().withdraw_vault(&vid, &20_000_000);
    h.invariant();
    assert_eq!(
        token::TokenClient::new(&h.e, &h.asset).balance(&h.owner),
        100_000_000
    );
}
#[test]
fn immutable_quotes_contexts_and_snapshot_changes() {
    let h = Harness::new();
    let sid = h.service();
    let q = h.quote(sid);
    let first = h.buy(&q);
    let second = h.buy(&q);
    assert_ne!(
        h.client().get_job(&first).context,
        h.client().get_job(&second).context
    );
    h.auth(
        &h.provider,
        "update_service_price",
        (sid, 6_000_000i128).into_val(&h.e),
        None,
    );
    h.client().update_service_price(&sid, &6_000_000);
    h.auth(
        &h.owner,
        "create_direct_job",
        (h.owner.clone(), q.clone()).into_val(&h.e),
        Some(q.price),
    );
    assert_eq!(
        h.client().try_create_direct_job(&h.owner, &q),
        Err(Ok(Error::StaleQuote.into()))
    );
    assert_eq!(h.client().get_job(&first).terms.price, 5_000_000);
    h.invariant();
    h.auth(
        &h.provider,
        "set_service_active",
        (sid, false).into_val(&h.e),
        None,
    );
    h.client().set_service_active(&sid, &false);
    h.e.ledger().with_mut(|l| l.timestamp = 1060);
    h.e.mock_auths(&[]);
    h.client().refund_job(&first);
    h.client().refund_job(&second);
    h.invariant();
}
#[test]
fn agent_limits_fail_without_any_accounting_changes() {
    let h = Harness::new();
    let sid = h.service();
    let vid = h.vault(sid, 20_000_000);
    let original = h.client().get_accounting();
    let mut q = h.quote(sid);
    q.price = 6_000_000;
    h.auth(
        &h.agent,
        "create_agent_job",
        (vid, q.clone()).into_val(&h.e),
        None,
    );
    assert_eq!(
        h.client().try_create_agent_job(&vid, &q),
        Err(Ok(Error::PerJobLimit.into()))
    );
    q.price = 5_000_000;
    q.service_id = 999;
    h.auth(
        &h.agent,
        "create_agent_job",
        (vid, q.clone()).into_val(&h.e),
        None,
    );
    assert_eq!(
        h.client().try_create_agent_job(&vid, &q),
        Err(Ok(Error::ServiceDenied.into()))
    );
    assert_eq!(original, h.client().get_accounting());
    assert_eq!(h.client().get_vault(&vid).gross_reserved_ever, 0);
    h.invariant();
}
#[test]
fn invalid_proof_and_unauthorized_settlement_never_pay() {
    let h = Harness::new();
    let sid = h.service();
    let jid = h.buy(&h.quote(sid));
    let j = h.client().get_job(&jid);
    let p = BytesN::from_array(&h.e, &[0; 256]);
    let signals = vec![
        &h.e,
        field_u64(&h.e, 1),
        field_u64(&h.e, 0),
        j.terms.snapshot.data.root,
        j.terms.scope_tag,
        field_u64(&h.e, 1),
        field_u64(&h.e, 1),
        field_u64(&h.e, 500),
        j.context,
    ];
    h.e.mock_auths(&[]);
    assert!(h.client().try_settle_job(&jid, &p, &signals).is_err());
    h.auth(
        &h.provider,
        "settle_job",
        (jid, p.clone(), signals.clone()).into_val(&h.e),
        None,
    );
    assert_eq!(
        h.client().try_settle_job(&jid, &p, &signals),
        Err(Ok(Error::Proof.into()))
    );
    assert_eq!(h.client().get_job(&jid).status, 1);
    assert_eq!(
        token::TokenClient::new(&h.e, &h.asset).balance(&h.provider),
        0
    );
    assert_eq!(
        token::TokenClient::new(&h.e, &h.asset).balance(&h.treasury),
        0
    );
    h.invariant();
}
