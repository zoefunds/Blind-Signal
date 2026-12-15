import postgres from 'postgres';
import {TransactionBuilder,type Transaction} from '@stellar/stellar-sdk';
import {identity,json} from './testnet-lib.mjs';
import {deployment} from './protocol-lib.js';
import {BlindSignalClient} from '../packages/sdk/src/index.ts';

if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL_REQUIRED');
const key=identity('buyer');
const client=new BlindSignalClient(deployment,{
 publicKey:key.publicKey(),networkPassphrase:deployment.networkPassphrase,
 signTransaction:async xdr=>{const tx=TransactionBuilder.fromXDR(xdr,deployment.networkPassphrase) as Transaction;tx.sign(key);return tx.toXDR();}
});
await client.verifyDeployment();
const quote=await client.quote(1n,500n);
const {expiresAt,fee,payout,asOfLedger,...terms}=quote;
const funded=await client.createDirectJob(terms);
if(funded.status!=='SUCCESS')throw new Error(`FUNDING_UNRESOLVED:${funded.hash}`);
const id=funded.result;
console.log(JSON.stringify({stage:'FUNDED',jobId:String(id),hash:funded.hash}));
const job=await client.waitForJob(id,{timeoutMs:600000});
if(job.status!==2)throw new Error(`HOSTED_PROVIDER_NOT_SETTLED:${job.status}`);
const receipt=await client.verifyReceipt(id);
if(!receipt.proofVerifiedOnChain)throw new Error('ON_CHAIN_PROOF_NOT_VERIFIED');
const sql=postgres(process.env.DATABASE_URL,{prepare:false});
const submission=await sql`SELECT tx_hash,status FROM provider_submissions WHERE deployment_id=${deployment.deploymentId} AND job_id=${String(id)}`;
await sql.end();
if(submission.length!==1||submission[0].status!=='CONFIRMED')throw new Error('HOSTED_PROVIDER_TX_UNCONFIRMED');
json('docs/evidence/hosted-provider-smoke.json',{
 deploymentId:deployment.deploymentId,serviceId:'1',snapshotVersion:String(quote.snapshot_version),
 jobId:String(id),fundingTx:funded.hash,settlementTx:submission[0].tx_hash,
 settlement:'CONFIRMED_ON_CHAIN',answer:job.answer,
 proofDigest:Buffer.from(job.proof_digest!).toString('hex')
});
console.log(JSON.stringify({stage:'PASS',jobId:String(id),answer:job.answer,settlementTx:submission[0].tx_hash}));
process.exit(0);
