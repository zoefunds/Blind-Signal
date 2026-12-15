#![no_std]
// Adapted from NethermindEth/stellar-private-payments circom-groth16-verifier,
// commit 95f1e4590b3ef0bec5d836d2f51d2b47b42e290e (Apache-2.0).
// Modifications: fixed 8-signal ABI, canonical scalar checks before conversion,
// explicit infinity rejection, generated threshold VK and VK hash accessor.
// Copyright 2025 Stellar Development Foundation (upstream LICENSE).
use soroban_sdk::crypto::bn254::{Bn254Fr, Bn254G1Affine as G1, Bn254G2Affine as G2};
use soroban_sdk::{BytesN, Env, Vec, contract, contractimpl, vec};
#[cfg(test)]
mod test;
mod vk;

const R: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

#[contract]
pub struct Verifier;

#[contractimpl]
impl Verifier {
    pub fn vk_hash(env: Env) -> BytesN<32> {
        BytesN::from_array(&env, &vk::HASH)
    }

    // Malformed curve points trap in native host validation (fail closed).
    // Inputs are bytes rather than Fr because Fr conversion reduces mod r.
    pub fn verify(env: Env, proof: BytesN<256>, signals: Vec<BytesN<32>>) -> bool {
        if signals.len() != 8 {
            return false;
        }
        let b = proof.to_array();
        if b[..64].iter().all(|x| *x == 0)
            || b[64..192].iter().all(|x| *x == 0)
            || b[192..].iter().all(|x| *x == 0)
        {
            return false;
        }
        let a = G1::from_bytes(BytesN::from_array(&env, &b[..64].try_into().unwrap()));
        let pb = G2::from_bytes(BytesN::from_array(&env, &b[64..192].try_into().unwrap()));
        let c = G1::from_bytes(BytesN::from_array(&env, &b[192..].try_into().unwrap()));
        let bn = env.crypto().bn254();
        let mut acc = G1::from_bytes(BytesN::from_array(&env, &vk::IC[0]));
        for i in 0..8u32 {
            let signal = signals.get(i).unwrap();
            if signal.to_array() >= R {
                return false;
            }
            let scalar = Bn254Fr::from_bytes(signal);
            let point = G1::from_bytes(BytesN::from_array(&env, &vk::IC[i as usize + 1]));
            acc = bn.g1_add(&acc, &bn.g1_mul(&point, &scalar));
        }
        bn.pairing_check(
            vec![
                &env,
                -a,
                G1::from_bytes(BytesN::from_array(&env, &vk::ALPHA)),
                acc,
                c,
            ],
            vec![
                &env,
                pb,
                G2::from_bytes(BytesN::from_array(&env, &vk::BETA)),
                G2::from_bytes(BytesN::from_array(&env, &vk::GAMMA)),
                G2::from_bytes(BytesN::from_array(&env, &vk::DELTA)),
            ],
        )
    }
}
