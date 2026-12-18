import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createApp} from '../../apps/api/src/app.ts';
import {chain} from '../../apps/api/src/runtime.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const cases={
  successful:'139c6fe567097e76bf56559759e65ae83eed41e2eb74c4ed0b9f8dda4a1a4693',
  failed:'6fb1552969e697bd6dcc6532a2bb76029e94187b33c6c18c0c1945f015feebd1',
  absent:'f'.repeat(64),
};
const app=createApp();
try{
 const results={};
 for(const [name,hash] of Object.entries(cases)){
  const response=await app.inject({method:'GET',url:`/v1/transactions/${hash}`});
  assert.equal(response.statusCode,200,response.body);
  assert.equal(response.headers['cache-control'],'no-store');
  const body=response.json();
  assert.equal(body.hash,hash);
  if(name==='absent'){
   assert.equal(body.status,'NOT_FOUND');
   assert.equal(body.statusSource,'TESTNET_RPC_AND_HORIZON');
   assert.equal(body.ledger,null);
   assert.equal(body.closedAtUtc,null);
  }else{
   assert.equal(body.status,name==='successful'?'SUCCESS':'FAILED');
   assert.equal(body.statusSource,'TESTNET_RPC');
   assert.equal(body.timeSource,'TESTNET_HORIZON_LEDGER');
   const ledgerResponse=await fetch(`${manifest.horizonUrl}/ledgers/${body.ledger}`,{signal:AbortSignal.timeout(15000)});
   assert.equal(ledgerResponse.status,200);
   const ledger=await ledgerResponse.json();
   assert.equal(body.closedAtUtc,new Date(ledger.closed_at).toISOString());
  }
  results[name]={hash,status:body.status,ledger:body.ledger,closedAtUtc:body.closedAtUtc,timeSource:body.timeSource};
 }
 const originalGetTransaction=chain.server.getTransaction.bind(chain.server);
 const originalFetch=globalThis.fetch;
 const fallbacks={};
 try{
  for(const mode of ['RPC_NOT_FOUND','RPC_OUTAGE']){
   chain.server.getTransaction=async()=>{if(mode==='RPC_OUTAGE')throw new Error('ISOLATED_RPC_OUTAGE');return {status:'NOT_FOUND'};};
   for(const name of ['successful','failed']){
    const response=await app.inject({method:'GET',url:`/v1/transactions/${cases[name]}`});
    assert.equal(response.statusCode,200,response.body);
    const body=response.json();
    assert.equal(body.status,results[name].status);
    assert.equal(body.ledger,results[name].ledger);
    assert.equal(body.closedAtUtc,results[name].closedAtUtc);
    assert.equal(body.statusSource,'TESTNET_HORIZON_TRANSACTION');
    fallbacks[`${mode}_${name}`]={status:body.status,ledger:body.ledger,closedAtUtc:body.closedAtUtc,statusSource:body.statusSource};
   }
   const absentResponse=await app.inject({method:'GET',url:`/v1/transactions/${cases.absent}`});
   assert.equal(absentResponse.statusCode,mode==='RPC_OUTAGE'?503:200);
   if(mode==='RPC_NOT_FOUND')assert.equal(absentResponse.json().status,'NOT_FOUND');
   fallbacks[`${mode}_absent`]={httpStatus:absentResponse.statusCode,status:mode==='RPC_OUTAGE'?'SOURCES_UNAVAILABLE':'NOT_FOUND'};
  }
  chain.server.getTransaction=async()=>({status:'NOT_FOUND'});
  globalThis.fetch=async(url,options)=>String(url)===`${manifest.horizonUrl}/transactions/${cases.successful}`?new Response(JSON.stringify({hash:'0'.repeat(64),successful:true,ledger:6302182}),{status:200,headers:{'content-type':'application/json'}}):originalFetch(url,options);
  const mismatched=await app.inject({method:'GET',url:`/v1/transactions/${cases.successful}`});
  assert.equal(mismatched.statusCode,503);
  fallbacks.INVALID_HORIZON_HASH={httpStatus:mismatched.statusCode,fixture:'ISOLATED_WRONG_HASH_RESPONSE'};
 }finally{chain.server.getTransaction=originalGetTransaction;globalThis.fetch=originalFetch;}
 const hosted=await fetch(`https://blind-signal-api.vercel.app/v1/transactions/${cases.successful}`,{signal:AbortSignal.timeout(30000),cache:'no-store'});
 assert.equal(hosted.status,200);
 const hostedBody=await hosted.json();
 assert.equal(hostedBody.status,results.successful.status);
 assert.equal(hostedBody.ledger,results.successful.ledger);
 assert.equal(hostedBody.closedAtUtc,results.successful.closedAtUtc);
 const evidence={checkedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,source:'LOCAL_API_AND_HOSTED_API_WITH_LIVE_RPC_AND_HORIZON',results,fallbacks,fallbackRpcState:'ISOLATED_FAULT_INJECTION_WITH_REAL_HORIZON',hostedStatus:hosted.status,hostedMatchedLocal:true,passed:true};
 writeFileSync('docs/evidence/ui/transaction-close-time-2026-12-18.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await app.close();}
