import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';
import {deployment} from './protocol-lib.js';

// A clean checkout can verify the MCP result without a local agent key or intent.
const evidence=JSON.parse(readFileSync('docs/evidence/constrained-mcp-run-2026-12-20.json','utf8')) as {deploymentId:string;vaultId:string;jobId:string;vaultCreationHash:string;agentFundingHash:string;providerSettlementHash:string;expectedPriceAtomic:string;expectedSnapshotVersion:string};
assert.equal(evidence.deploymentId,deployment.deploymentId);
const client=new BlindSignalClient(deployment);await client.verifyDeployment();
const vault=await client.getVault(BigInt(evidence.vaultId)),job=await client.getJob(BigInt(evidence.jobId));
assert.equal(job.status,2);assert.equal(job.answer,true);
assert.equal(job.terms.funding.tag,'Vault');assert.equal(job.terms.funding.values[0],BigInt(evidence.vaultId));
assert.equal(job.terms.price,BigInt(evidence.expectedPriceAtomic));
assert.equal(job.terms.snapshot.data.version,BigInt(evidence.expectedSnapshotVersion));
assert.equal(vault.available,0n);assert.equal(vault.pending,0n);assert.equal(vault.gross_reserved_ever,5_000_000n);
async function get<T>(url:string):Promise<T>{const response=await fetch(url,{headers:{'cache-control':'no-cache'},signal:AbortSignal.timeout(30000)});assert.equal(response.status,200,url);return await response.json() as T;}
type Tx={successful:boolean;ledger:number;source_account:string};
const tx=(hash:string)=>get<Tx>(`${deployment.horizonUrl}/transactions/${hash}`);
const [creation,funding,settlement]=await Promise.all([tx(evidence.vaultCreationHash),tx(evidence.agentFundingHash),tx(evidence.providerSettlementHash)]);
assert(creation.successful&&funding.successful&&settlement.successful);
assert.equal(creation.source_account,vault.owner);assert.equal(funding.source_account,vault.agent);assert.equal(settlement.source_account,job.terms.provider);
assert(creation.ledger<funding.ledger&&funding.ledger<settlement.ledger);
type Proof={data:{bundle:{proofHex:string;signalsHex:string[];vkHash:string}}};
const proof=await get<Proof>(`https://blind-signal-api.vercel.app/v1/jobs/${evidence.jobId}/proof`);
const verified=await client.verifyReceipt(BigInt(evidence.jobId),proof.data.bundle);
assert.equal(verified.proofVerifiedOnChain,true);assert.equal(verified.publicBundleVerified,true);
type Effect={type:string;account:string;asset_code?:string;asset_issuer?:string;amount?:string};
type Effects={_embedded:{records:Effect[]}};
const effects=await get<Effects>(`${deployment.horizonUrl}/transactions/${evidence.providerSettlementHash}/effects?limit=200`);
const official=(row:Effect)=>row.asset_code===deployment.asset.code&&row.asset_issuer===deployment.asset.issuer;
assert(effects._embedded.records.some(row=>official(row)&&row.type==='account_credited'&&row.account===job.terms.provider&&row.amount==='0.4900000'));
assert(effects._embedded.records.some(row=>official(row)&&row.type==='account_credited'&&row.account===deployment.treasury&&row.amount==='0.0100000'));
console.log(JSON.stringify({network:'Stellar Testnet',vaultId:evidence.vaultId,jobId:evidence.jobId,creationLedger:creation.ledger,fundingLedger:funding.ledger,settlementLedger:settlement.ledger,proofVerifiedOnChain:true,publicBundleVerified:true,noSigning:true,passed:true}));
