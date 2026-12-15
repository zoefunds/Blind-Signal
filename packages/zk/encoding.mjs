import { randomBytes, createHash } from 'node:crypto';
import { buildPoseidon } from 'circomlibjs';

export const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const BASE_FIELD = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
export const SIGNALS = Object.freeze(['answer', 'job_tag', 'root', 'scope_tag', 'snapshot_version', 'template_id', 'threshold', 'job_context']);
export function field(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value) || BigInt(value) >= FIELD) throw new Error('NONCANONICAL_FIELD');
  return BigInt(value);
}
export function randomField() {
  for (;;) {
    const n = BigInt('0x' + randomBytes(32).toString('hex'));
    if (n > 0n && n < FIELD) return n.toString();
  }
}
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function fieldBytes(value) {
  return Buffer.from(field(value).toString(16).padStart(64, '0'), 'hex');
}
function coordinate(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value) || BigInt(value) >= BASE_FIELD) throw new Error('NONCANONICAL_COORDINATE');
  return Buffer.from(BigInt(value).toString(16).padStart(64, '0'), 'hex');
}
export const g1 = p => Buffer.concat([coordinate(p[0]), coordinate(p[1])]);
// Soroban Fp2 order is imaginary then real, unlike snarkjs JSON.
export const g2 = p => Buffer.concat([coordinate(p[0][1]), coordinate(p[0][0]), coordinate(p[1][1]), coordinate(p[1][0])]);
export const encodeProof = p => Buffer.concat([g1(p.pi_a), g2(p.pi_b), g1(p.pi_c)]);
let poseidonPromise;
export async function commitment(input) {
  poseidonPromise ??= buildPoseidon();
  const p = await poseidonPromise;
  const h = xs => p.F.toObject(p(xs));
  if (input.values.length !== 16) throw new Error('EXACTLY_16_SLOTS');
  const values = input.values.map(x => {
    const n = field(x);
    if (n >= 2n ** 32n) throw new Error('VALUE_RANGE');
    return n;
  });
  const salt = field(input.salt), scope = field(input.scope_tag), version = field(input.snapshot_version), template = field(input.template_id);
  if (!salt || version >= 2n ** 64n || (template !== 1n && template !== 2n)) throw new Error('SNAPSHOT_RANGE');
  let root = h([1n, scope, template, version, salt]);
  for (let i = 0; i < 16; i++) root = h([2n, root, BigInt(i), values[i]]);
  return root.toString();
}
