import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from '@playwright/test';
import {json} from './testnet-lib.mjs';
import {chain,deployment} from '../apps/api/src/runtime.js';

const path='docs/evidence/mcp-live-smoke.json',existing=JSON.parse(readFileSync(path,'utf8'));
const vault=await chain.getVault(3n),receipt=await chain.verifyReceipt(11n);
assert.equal(receipt.proofVerifiedOnChain,true);assert.equal(receipt.job.status,2);
assert.equal(vault.gross_reserved_ever,5_000_000n);assert.equal(vault.gross_cap,5_000_000n);assert.equal(vault.pending,0n);assert.equal(vault.available,5_000_000n);
const apiReceiptResponse=await fetch('https://blind-signal-api.vercel.app/v1/jobs/11/receipt');assert.equal(apiReceiptResponse.status,200);
const apiReceipt=(await apiReceiptResponse.json()).data;
const hashes=(apiReceipt.transactions as {tx_hash:string}[]).map(row=>row.tx_hash);
assert.equal(hashes.length,2);assert(hashes.includes(existing.fundingHash));
const settlementHash=hashes.find(hash=>hash!==existing.fundingHash)!;
const proofResponse=await fetch('https://blind-signal-api.vercel.app/v1/jobs/11/proof');assert.equal(proofResponse.status,200);
const proof=(await proofResponse.json()).data;assert.equal(proof.tx_hash,settlementHash);
assert.equal(proof.digest,Buffer.from(receipt.job.proof_digest!).toString('hex'));
const browser=await chromium.launch({headless:true});let browserIndependentVerification=false;const pageErrors:string[]=[];
try{const page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>pageErrors.push(e.message));await page.goto('https://blind-signal.vercel.app/receipts/11',{waitUntil:'networkidle',timeout:90000});await page.getByRole('button',{name:'Independently verify public proof'}).click();await page.getByText('Confirmed job state records atomic settlement').waitFor({timeout:90000});browserIndependentVerification=pageErrors.length===0;}finally{await browser.close();}
assert(browserIndependentVerification);
json(path,{...existing,deploymentId:deployment.deploymentId,vaultCreateHash:JSON.parse(readFileSync('docs/evidence/mcp-vault-smoke.json','utf8')).txHash,providerSettlementHash:settlementHash,hostedSettlement:'SUCCESS',proofVerifiedOnChain:true,proofDigest:proof.digest,answer:receipt.job.answer,availableAtomic:String(vault.available),pendingAtomic:String(vault.pending),grossReservedEverAtomic:String(vault.gross_reserved_ever),grossCapAtomic:String(vault.gross_cap),browserIndependentVerification,pageErrors});
console.log(JSON.stringify({jobId:'11',fundingHash:existing.fundingHash,settlementHash,proofVerifiedOnChain:true,browserIndependentVerification,repeatJobCountUnchanged:existing.replayJobCountBefore===existing.replayJobCountAfter}));
