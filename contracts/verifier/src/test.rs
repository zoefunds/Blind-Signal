extern crate std;
use super::*;
use std::{format, fs, vec::Vec as StdVec};

fn unhex<const N: usize>(s: &str) -> [u8; N] {
    let v: StdVec<u8> = (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect();
    v.try_into().unwrap()
}
fn bundle(e: &Env, name: &str) -> (BytesN<256>, Vec<BytesN<32>>) {
    let p = format!("../../docs/evidence/proof-{name}.json");
    let j: serde_json::Value = serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap();
    let proof = BytesN::from_array(e, &unhex(j["proofHex"].as_str().unwrap()));
    let mut signals = Vec::new(e);
    for s in j["signalsHex"].as_array().unwrap() {
        signals.push_back(BytesN::from_array(e, &unhex(s.as_str().unwrap())));
    }
    (proof, signals)
}
#[test]
fn real_groth16_vectors_and_negative_signals() {
    let e = Env::default();
    let id = e.register(Verifier, ());
    let c = VerifierClient::new(&e, &id);
    for name in [
        "inventory-yes",
        "inventory-no",
        "inventory-equality",
        "revenue-yes",
        "revenue-no",
        "zero",
        "max",
    ] {
        let (proof, signals) = bundle(&e, name);
        assert!(c.verify(&proof, &signals));
    }
    let (proof, signals) = bundle(&e, "inventory-yes");
    for i in 0..8u32 {
        let mut changed = signals.clone();
        let mut bytes = changed.get(i).unwrap().to_array();
        bytes[31] ^= 1;
        changed.set(i, BytesN::from_array(&e, &bytes));
        assert!(!c.verify(&proof, &changed));
    }
    let mut changed = signals.clone();
    changed.set(0, BytesN::from_array(&e, &R));
    assert!(!c.verify(&proof, &changed));
    assert!(!c.verify(&BytesN::from_array(&e, &[0; 256]), &signals));
    let mut short = signals.clone();
    short.pop_back();
    assert!(!c.verify(&proof, &short));
    let mut malformed = proof.to_array();
    malformed[0] = 0xff;
    assert!(
        c.try_verify(&BytesN::from_array(&e, &malformed), &signals)
            .is_err()
    );
}
