import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync,
  readFileSync, renameSync, rmdirSync, writeSync,
} from 'node:fs';
import { spawn } from 'node:child_process';
import { Horizon, Keypair, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { BlindSignalClient, type Mutation, type Signer } from '@blindsignal/sdk';
import { AgentObjective, Id, wire } from '../../../packages/schemas/src/index.ts';
import { identity } from '../../../scripts/testnet-lib.mjs';
import manifest from '../../../deployments/testnet.json' with { type: 'json' };

type Intent = {
  deploymentId: string;
  action: 'purchase' | 'refund';
  wallet: string;
  walletAddress: string;
  serviceId?: string;
  threshold?: string;
  jobId?: string;
  hash?: string;
  signedXdr?: string;
};
const help = `BlindSignal CLI — Stellar Testnet only
Usage: pnpm cli <command> [options] [--json]

  discover [--template inventory|revenue] [--fresh]
  quote --service ID --threshold ID
  status --job ID
  receipt verify --job ID
  purchase --service ID --threshold ID --wallet NAME --intent ID --yes
  refund --job ID --wallet NAME --intent ID --yes
  agent demo --vault ID --objective inventory|revenue --scope-tag HEX --threshold ID
    --max-price-atomic ATOMIC --service-ids ID[,ID] [--max-steps 1..6]
    [--max-time-seconds 30..900] --run-id ID --yes

Purchase/refund use an EXISTING encrypted local Testnet identity in private/NAME.enc.json.
Use a stable --intent to reconcile the same transaction after interruption.
Add --resubmit-same only after inspecting an unresolved saved hash; it never signs a new intent.
The CLI never prints wallet secrets. --yes authorizes the specified Testnet money action.
`;
const raw = process.argv.slice(2);
const json = raw.includes('--json');
const options = new Map<string, string | true>();
const positionals: string[] = [];
const valued = new Set(['--template', '--service', '--threshold', '--job', '--wallet', '--intent', '--vault', '--objective', '--run-id', '--scope-tag', '--max-price-atomic', '--service-ids', '--max-steps', '--max-time-seconds']);
const switches = new Set(['--json', '--fresh', '--yes', '--resubmit-same', '--help']);
function parseArguments() {
  for (let i = 0; i < raw.length; i++) {
    const token = raw[i];
    if (!token.startsWith('--')) { positionals.push(token); continue; }
    if (options.has(token) || (!valued.has(token) && !switches.has(token))) throw new Error(`INVALID_OPTION:${token}`);
    if (valued.has(token)) {
      const value = raw[++i];
      if (!value || value.startsWith('--')) throw new Error(`MISSING_OPTION_VALUE:${token}`);
      options.set(token, value);
    } else options.set(token, true);
  }
}
function option(name: string) {
  const value = options.get(name);
  if (typeof value !== 'string') throw new Error(`REQUIRED_OPTION:${name}`);
  return value;
}
function id(name: string) { return BigInt(Id.parse(option(name))); }
function intentName() {
  const value = option('--intent');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw new Error('INTENT_ID_INVALID');
  return value;
}
function output(value: unknown) {
  const rendered = JSON.stringify(wire(value), null, json ? 0 : 2);
  process.stdout.write(`${rendered}\n`);
}
function localSigner(name: string): Signer {
  if (!/^[a-z-]+$/.test(name)) throw new Error('WALLET_NAME_INVALID');
  if (!existsSync(`private/${name}.enc.json`) || !existsSync('private/wrapping-key'))
    throw new Error('LOCAL_WALLET_NOT_FOUND');
  const key: Keypair = identity(name);
  return {
    publicKey: key.publicKey(), networkPassphrase: manifest.networkPassphrase,
    signTransaction: async (xdr) => {
      const tx = TransactionBuilder.fromXDR(xdr, manifest.networkPassphrase) as Transaction;
      tx.sign(key);
      return tx.toXDR();
    },
  };
}
function storeIntent(path: string, state: Intent) {
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, 'w', 0o600);
  try { writeSync(fd, JSON.stringify(state)); fsyncSync(fd); }
  finally { closeSync(fd); }
  renameSync(tmp, path);
}
async function moneyAction(action: 'purchase' | 'refund') {
  const wallet = option('--wallet'), intent = intentName();
  const serviceId = action === 'purchase' ? id('--service').toString() : undefined;
  const threshold = action === 'purchase' ? id('--threshold').toString() : undefined;
  const jobId = action === 'refund' ? id('--job').toString() : undefined;
  const dir = 'private/cli-intents';
  const path = `${dir}/${intent}.json`, lock = `${dir}/${intent}.lock`;
  if (!existsSync(path) && !options.has('--yes'))
    throw new Error('EXPLICIT_TESTNET_SPEND_CONFIRMATION_REQUIRED:--yes');
  const signer = localSigner(wallet);
  const client = new BlindSignalClient(manifest, signer);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { mkdirSync(lock, { mode: 0o700 }); }
  catch { throw new Error('INTENT_BUSY'); }
  try {
    const state: Intent = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8')) as Intent
      : { deploymentId: manifest.deploymentId, action, wallet, walletAddress: signer.publicKey, serviceId, threshold, jobId };
    if (state.deploymentId !== manifest.deploymentId || state.action !== action ||
      state.wallet !== wallet || state.walletAddress !== signer.publicKey ||
      state.serviceId !== serviceId || state.threshold !== threshold || state.jobId !== jobId)
      throw new Error('INTENT_BOUND_TO_OTHER_ACTION');
    await client.verifyDeployment();
    const method: Mutation = action === 'purchase' ? 'create_direct_job' : 'refund_job';
    async function confirmed(hash: string) {
      const tx = await client.server.getTransaction(hash);
      if (tx.status !== 'SUCCESS') return null;
      if (action === 'purchase') {
        const fundedId = client.abi.spec.funcResToNative(method, tx.returnValue!) as bigint;
        const job = await client.getJob(fundedId);
        if (job.terms.buyer !== signer.publicKey || job.terms.service_id !== BigInt(serviceId!) ||
          job.terms.threshold !== BigInt(threshold!)) throw new Error('CONFIRMED_JOB_MISMATCH');
        return { status: 'SUCCESS', action, intent, hash, ledger: tx.ledger, jobId: fundedId, job };
      }
      const job = await client.getJob(BigInt(jobId!));
      if (job.status !== 3) throw new Error('CONFIRMED_REFUND_MISMATCH');
      return { status: 'SUCCESS', action, intent, hash, ledger: tx.ledger, jobId, job };
    }
    if (state.hash) {
      const prior = await client.server.getTransaction(state.hash);
      if (prior.status === 'SUCCESS') { output(await confirmed(state.hash)); return; }
      if (prior.status === 'FAILED') { output({ status: 'FAILED', action, intent, hash: state.hash }); process.exitCode = 4; return; }
      if (prior.status === 'NOT_FOUND' && options.has('--resubmit-same')) {
        if (!options.has('--yes')) throw new Error('EXPLICIT_TESTNET_SPEND_CONFIRMATION_REQUIRED:--yes');
        if (!state.signedXdr) throw new Error('SAVED_ENVELOPE_UNAVAILABLE');
        const result = await client.recoverSigned(method, state.hash, state.signedXdr, signer.publicKey);
        if (result.status === 'SUCCESS') { output(await confirmed(state.hash)); return; }
      }
      output({ status: 'PENDING', action, intent, hash: state.hash, rpcStatus: prior.status,
        next: prior.status === 'NOT_FOUND' ? 'Inspect the original hash. Use --resubmit-same only to resend its exact saved envelope.' : 'Reconcile the original hash before another money action.' });
      process.exitCode = 3;
      return;
    }
    if (options.has('--resubmit-same')) throw new Error('NO_SAVED_ENVELOPE');
    if (!options.has('--yes')) throw new Error('EXPLICIT_TESTNET_SPEND_CONFIRMATION_REQUIRED:--yes');
    let args: object;
    if (action === 'purchase') {
      const quote = await client.quote(BigInt(serviceId!), BigInt(threshold!));
      const account = await new Horizon.Server(manifest.horizonUrl).loadAccount(signer.publicKey);
      const line = account.balances.find((balance) =>
        'asset_code' in balance && balance.asset_code === manifest.asset.code &&
        balance.asset_issuer === manifest.asset.issuer);
      if (!line) throw new Error('OFFICIAL_TESTNET_USDC_TRUSTLINE_REQUIRED');
      const [whole, fractional = ''] = line.balance.split('.');
      if (!/^[0-9]+$/.test(whole) || !/^[0-9]{0,7}$/.test(fractional))
        throw new Error('INVALID_HORIZON_USDC_BALANCE');
      const balanceAtomic = BigInt(whole) * 10_000_000n + BigInt(fractional.padEnd(7, '0'));
      if (balanceAtomic < quote.price) throw new Error('INSUFFICIENT_OFFICIAL_TESTNET_USDC');
      const { expiresAt, fee, payout, asOfLedger, ...terms } = quote;
      args = { buyer: signer.publicKey, quote: terms };
      output({ stage: 'SIGNING_TESTNET_PURCHASE', intent, buyer: signer.publicKey,
        serviceId, threshold, priceAtomic: quote.price, feeAtomic: fee, payoutAtomic: payout,
        walletBalanceAtomic: balanceAtomic,
        snapshotVersion: quote.snapshot_version, quoteValidUntil: quote.valid_until,
        jobExpiresAtEstimate: expiresAt, asOfLedger });
    } else {
      const job = await client.getJob(BigInt(jobId!));
      if (job.status === 3) { output({ status: 'ALREADY_REFUNDED', jobId }); return; }
      if (job.status !== 1) throw new Error('JOB_NOT_FUNDED');
      if ((await client.ledger()).timestamp < job.terms.expires_at) throw new Error('REFUND_TOO_EARLY');
      args = { id: BigInt(jobId!) };
      output({ stage: 'SIGNING_TESTNET_REFUND', intent, jobId,
        originalBuyer: job.terms.buyer, funding: job.terms.funding,
        amountAtomic: job.terms.price });
    }
    storeIntent(path, state);
    try {
      const result = await client.mutate(method, args, (hash, signedXdr) => {
        state.hash = hash; state.signedXdr = signedXdr; storeIntent(path, state);
      });
      if (result.status === 'SUCCESS') output(await confirmed(result.hash));
      else { output({ status: 'PENDING', action, intent, hash: result.hash }); process.exitCode = 3; }
    } catch (error) {
      if (!state.hash) throw error;
      output({ status: 'PENDING', action, intent, hash: state.hash,
        error: error instanceof Error ? error.message : 'SUBMISSION_UNRESOLVED',
        next: 'Reconcile the original hash before another money action.' });
      process.exitCode = 3;
    }
  } finally { rmdirSync(lock); }
}
async function agentDemo() {
  const vault = id('--vault').toString();
  const objective = option('--objective');
  if (objective !== 'inventory' && objective !== 'revenue') throw new Error('OBJECTIVE_NOT_ALLOWED');
  const runId = option('--run-id');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(runId)) throw new Error('RUN_ID_INVALID');
  if (!options.has('--yes')) throw new Error('EXPLICIT_TESTNET_SPEND_CONFIRMATION_REQUIRED:--yes');
  if (!existsSync('private/agent.enc.json')) throw new Error('LOCAL_AGENT_WALLET_NOT_FOUND');
  const typed=options.has('--scope-tag')?AgentObjective.parse({
    type:objective,vaultId:vault,templateId:objective==='inventory'?1:2,
    scopeTag:option('--scope-tag'),threshold:option('--threshold'),maxPriceAtomic:option('--max-price-atomic'),
    maxSteps:options.has('--max-steps')?Number(option('--max-steps')):6,
    maxTimeSeconds:options.has('--max-time-seconds')?Number(option('--max-time-seconds')):300,
    allowedServiceIds:option('--service-ids').split(','),
  }):null;
  if(!typed&&!existsSync(`private/agent-runs/${runId}.json`))throw new Error('AGENT_OBJECTIVE_FIELDS_REQUIRED');
  const args=['--import=tsx','apps/agent/src/runner.ts','--vault',vault,'--objective',objective,'--run-id',runId];
  if(typed)args.push('--scope-tag',typed.scopeTag,'--threshold',typed.threshold,'--max-price-atomic',typed.maxPriceAtomic,'--service-ids',typed.allowedServiceIds.join(','),'--max-steps',String(typed.maxSteps),'--max-time-seconds',String(typed.maxTimeSeconds));
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  await new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => { process.exitCode = code ?? 1; resolve(); });
  });
}
async function main() {
  parseArguments();
  if (!positionals.length || positionals[0] === 'help' || options.has('--help')) {
    process.stdout.write(help); return;
  }
  const client = new BlindSignalClient(manifest);
  const command = positionals.join(' ');
  if (command === 'discover') {
    const template = options.get('--template');
    if (template && template !== 'inventory' && template !== 'revenue') throw new Error('TEMPLATE_NOT_ALLOWED');
    await client.verifyDeployment();
    const ledger = await client.ledger();
    const services = [];
    for (const service of await client.listServices()) {
      if (!service.active || (template && service.terms.template_id !== (template === 'inventory' ? 1 : 2))) continue;
      const snapshot = service.latest ? await client.getSnapshot(service.id, service.latest) : null;
      const fresh = !!snapshot && snapshot.data.observed_at + service.terms.max_age >= ledger.timestamp + 30n;
      if (options.has('--fresh') && !fresh) continue;
      services.push({ service, snapshot, fresh });
    }
    output({ network: 'testnet', asOfLedger: ledger.sequence, services });
  } else if (command === 'quote') {
    output({ network: 'testnet', quote: await client.quote(id('--service'), id('--threshold')) });
  } else if (command === 'status') {
    await client.verifyDeployment();
    output({ network: 'testnet', job: await client.getJob(id('--job')) });
  } else if (command === 'receipt verify') {
    const jobId = id('--job');
    const res = await fetch(`https://blind-signal-api.vercel.app/v1/jobs/${jobId}/proof`,
      { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`PUBLIC_PROOF_UNAVAILABLE:${res.status}`);
    const body = await res.json() as { data?: { bundle?: { proofHex: string; signalsHex: string[]; vkHash: string } } };
    if (!body.data?.bundle) throw new Error('PUBLIC_PROOF_UNAVAILABLE');
    output({ network: 'testnet', receipt: await client.verifyReceipt(jobId, body.data.bundle) });
  } else if (command === 'purchase' || command === 'refund') {
    await moneyAction(command);
  } else if (command === 'agent demo') {
    await agentDemo();
  } else throw new Error(`UNKNOWN_COMMAND:${command}`);
}
main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(json ? `${JSON.stringify({ status: 'ERROR', error: message })}\n` : `BlindSignal CLI error: ${message}\n`);
  process.exitCode = 2;
});
