import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { Keypair, Networks, Asset, rpc, Horizon, TransactionBuilder, Operation, Contract, nativeToScVal, scValToNative } from '@stellar/stellar-sdk';
export { Keypair, Networks, Asset, rpc, TransactionBuilder, Operation, Contract, nativeToScVal, scValToNative };
export const NETWORK = Networks.TESTNET;
export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const server = new rpc.Server(RPC_URL);
export const horizon = new Horizon.Server('https://horizon-testnet.stellar.org');
export const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
export const SAC = USDC.contractId(NETWORK);
export const json = (path, data) => writeFileSync(path, JSON.stringify(data, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n');
export async function network() {
  const n = await server.getNetwork();
  if (n.passphrase !== NETWORK || n.protocolVersion < 25) throw new Error('WRONG_NETWORK_OR_UNSUPPORTED_PROTOCOL');
  return n;
}
export function sealPrivate(path, value) {
  const key = readFileSync('private/wrapping-key'), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  writeFileSync(path,JSON.stringify({iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:ciphertext.toString('hex')}),{mode:0o600,flag:'wx'});
}
export function openPrivate(path) {
  const d=JSON.parse(readFileSync(path)), key=readFileSync('private/wrapping-key');
  const cipher=createDecipheriv('aes-256-gcm',key,Buffer.from(d.iv,'hex'));cipher.setAuthTag(Buffer.from(d.tag,'hex'));
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(d.ciphertext,'hex')),cipher.final()]).toString('utf8'));
}
// Dedicated ephemeral testnet identities only. Files never leave ignored private/.
// Local wrapping key has filesystem protection; a host compromise defeats it.
// The historical buyer key overlaps the installed wallet; normal local signing must never load it.
export function identity(name) {
  if (!/^[a-z-]+$/.test(name)) throw new Error('IDENTITY_NAME');
  if (name === 'legacy-buyer') throw new Error('LEGACY_BUYER_LOCAL_SIGNING_DISABLED');
  mkdirSync('private', { recursive: true, mode: 0o700 });
  const wrapPath = 'private/wrapping-key';
  if (!existsSync(wrapPath)) writeFileSync(wrapPath, randomBytes(32), { mode: 0o600, flag: 'wx' });
  const key = readFileSync(wrapPath), path = `private/${name}.enc.json`;
  if (!existsSync(path)) {
    const kp = Keypair.random(), iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(kp.secret(), 'utf8'), cipher.final()]);
    writeFileSync(path, JSON.stringify({ publicKey: kp.publicKey(), iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: ciphertext.toString('hex') }), { mode: 0o600, flag: 'wx' });
  }
  const stored = JSON.parse(readFileSync(path, 'utf8'));
  if (name === 'buyer' && existsSync('private/legacy-buyer.enc.json')) {
    const legacy = JSON.parse(readFileSync('private/legacy-buyer.enc.json', 'utf8'));
    if (stored.publicKey === legacy.publicKey) throw new Error('BUYER_MUST_NOT_SHARE_INSTALLED_WALLET_ADDRESS');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(stored.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(stored.tag, 'hex'));
  return Keypair.fromSecret(Buffer.concat([decipher.update(Buffer.from(stored.ciphertext, 'hex')), decipher.final()]).toString('utf8'));
}
export async function classic(kp, ops) {
  await network();
  let b = new TransactionBuilder(await horizon.loadAccount(kp.publicKey()), { fee: '1000', networkPassphrase: NETWORK });
  for (const op of ops) b = b.addOperation(op);
  const tx = b.setTimeout(180).build(); tx.sign(kp);
  const result = await horizon.submitTransaction(tx);
  if (!result.successful) throw new Error('CLASSIC_FAILED');
  return result.hash;
}
export async function build(kp, op) {
  await network();
  return new TransactionBuilder(await server.getAccount(kp.publicKey()), { fee: '1000', networkPassphrase: NETWORK }).addOperation(op).setTimeout(180).build();
}
export async function submit(kp, op, label) {
  const priorPath = `docs/evidence/${label}-submission.json`;
  if (existsSync(priorPath)) {
    const prior = JSON.parse(readFileSync(priorPath));
    const result = await server.getTransaction(prior.hash);
    if (result.status !== 'SUCCESS') throw new Error(`PRIOR_SUBMISSION_REQUIRES_RECONCILIATION:${prior.hash}:${result.status}`);
    json(`docs/evidence/${label}.json`, { hash: prior.hash, label, status: result.status, ledger: result.ledger, createdAt: result.createdAt, minResourceFee: prior.minResourceFee, resultXdr: result.resultXdr.toXDR('base64'), returnValue: result.returnValue?.toXDR('base64') });
    return result;
  }
  const tx = await build(kp, op);
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) {
    json(`docs/evidence/${label}-simulation-error.json`, {error: sim.error, events: sim.events?.map(e => e.toJSON())});
    throw new Error(`SIMULATION_FAILED:${label}:${sim.error ?? 'restore required'}`);
  }
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(kp);
  const hash = Buffer.from(prepared.hash()).toString('hex');
  mkdirSync('docs/evidence', { recursive: true });
  json(`docs/evidence/${label}-submission.json`, { hash, label, status: 'SUBMITTING', minResourceFee: sim.minResourceFee, resources: sim.transactionData.build().resources.toXDR('base64') });
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') throw new Error(`SUBMISSION_FAILED:${label}:${hash}`);
  console.log(label, 'submitted', hash);
  for (let i = 0; i < 90; i++) {
    const result = await server.getTransaction(hash);
    if (result.status === 'SUCCESS') {
      json(`docs/evidence/${label}.json`, { hash, label, status: result.status, ledger: result.ledger, createdAt: result.createdAt, minResourceFee: sim.minResourceFee, resultXdr: result.resultXdr.toXDR('base64'), returnValue: result.returnValue?.toXDR('base64') });
      console.log(label, 'confirmed ledger', result.ledger);
      return result;
    }
    if (result.status === 'FAILED') throw new Error(`CONFIRMED_FAILED:${label}:${hash}`);
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error(`PENDING_RECONCILE_BEFORE_RETRY:${hash}`);
}
export async function read(kp, id, method, args = []) {
  const sim = await server.simulateTransaction(await build(kp, new Contract(id).call(method, ...args)));
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`READ_FAILED:${method}:${sim.error}`);
  return scValToNative(sim.result.retval);
}
