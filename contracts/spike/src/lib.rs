#![no_std]
// PHASE 0 ONLY: single-job feasibility contract, not the marketplace protocol.
use soroban_sdk::{
    Address, BytesN, Env, Vec, contract, contracterror, contractimpl, contracttype, symbol_short,
    token, xdr::ToXdr,
};
#[soroban_sdk::contractclient(name = "VerifierClient")]
pub trait VerifierInterface {
    fn verify(e: Env, proof: BytesN<256>, signals: Vec<BytesN<32>>) -> bool;
}

#[contracttype]
#[derive(Clone)]
pub struct Terms {
    pub buyer: Address,
    pub provider: Address,
    pub treasury: Address,
    pub asset: Address,
    pub verifier: Address,
    // root, scope_tag, snapshot_version, template_id, threshold (all immutable)
    pub inputs: Vec<BytesN<32>>,
}
#[contracttype]
#[derive(Clone)]
pub enum Key {
    Terms,
    Context,
    Expiry,
    State,
}
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    State = 1,
    Expired = 2,
    Input = 3,
    Proof = 4,
    Early = 5,
}
#[contract]
pub struct Spike;

fn touch(e: &Env) {
    e.storage().instance().extend_ttl(17280, 518400);
}
#[contractimpl]
impl Spike {
    pub fn __constructor(e: Env, terms: Terms) {
        assert!(terms.inputs.len() == 5);
        let encoded = (
            symbol_short!("BSspike1"),
            e.ledger().network_id(),
            e.current_contract_address(),
            terms.clone(),
            5_000_000i128,
        )
            .to_xdr(&e);
        let digest = e.crypto().sha256(&encoded).to_array();
        let mut context = [0u8; 32];
        context[1..].copy_from_slice(&digest[..31]);
        e.storage().instance().set(&Key::Terms, &terms);
        e.storage()
            .instance()
            .set(&Key::Context, &BytesN::from_array(&e, &context));
        e.storage().instance().set(&Key::State, &0u32);
        touch(&e);
    }
    pub fn context(e: Env) -> BytesN<32> {
        e.storage().instance().get(&Key::Context).unwrap()
    }
    pub fn state(e: Env) -> u32 {
        e.storage().instance().get(&Key::State).unwrap()
    }
    pub fn fund(e: Env) -> Result<(), Error> {
        if Self::state(e.clone()) != 0 {
            return Err(Error::State);
        }
        let t: Terms = e.storage().instance().get(&Key::Terms).unwrap();
        t.buyer.require_auth();
        e.storage().instance().set(&Key::State, &1u32);
        e.storage().instance().set(
            &Key::Expiry,
            &e.ledger().timestamp().checked_add(3600).unwrap(),
        );
        token::TokenClient::new(&e, &t.asset).transfer(
            &t.buyer,
            &e.current_contract_address(),
            &5_000_000,
        );
        touch(&e);
        Ok(())
    }
    pub fn settle(e: Env, proof: BytesN<256>, signals: Vec<BytesN<32>>) -> Result<(), Error> {
        if Self::state(e.clone()) != 1 {
            return Err(Error::State);
        }
        let t: Terms = e.storage().instance().get(&Key::Terms).unwrap();
        t.provider.require_auth();
        let expiry: u64 = e.storage().instance().get(&Key::Expiry).unwrap();
        if e.ledger().timestamp() >= expiry {
            return Err(Error::Expired);
        }
        if signals.len() != 8 {
            return Err(Error::Input);
        }
        let answer = signals.get(0).unwrap().to_array();
        if answer[..31].iter().any(|b| *b != 0) || answer[31] > 1 {
            return Err(Error::Input);
        }
        for i in 0..5 {
            if signals.get(i + 2).unwrap() != t.inputs.get(i).unwrap() {
                return Err(Error::Input);
            }
        }
        if signals.get(7).unwrap() != Self::context(e.clone()) {
            return Err(Error::Input);
        }
        if !VerifierClient::new(&e, &t.verifier).verify(&proof, &signals) {
            return Err(Error::Proof);
        }
        e.storage().instance().set(&Key::State, &2u32);
        let token = token::TokenClient::new(&e, &t.asset);
        token.transfer(&e.current_contract_address(), &t.provider, &4_900_000);
        token.transfer(&e.current_contract_address(), &t.treasury, &100_000);
        touch(&e);
        Ok(())
    }
    pub fn refund(e: Env) -> Result<(), Error> {
        if Self::state(e.clone()) != 1 {
            return Err(Error::State);
        }
        let expiry: u64 = e.storage().instance().get(&Key::Expiry).unwrap();
        if e.ledger().timestamp() < expiry {
            return Err(Error::Early);
        }
        let t: Terms = e.storage().instance().get(&Key::Terms).unwrap();
        e.storage().instance().set(&Key::State, &3u32);
        token::TokenClient::new(&e, &t.asset).transfer(
            &e.current_contract_address(),
            &t.buyer,
            &5_000_000,
        );
        touch(&e);
        Ok(())
    }
}
