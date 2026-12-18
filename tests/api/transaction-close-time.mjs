import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createApp} from '../../apps/api/src/app.ts';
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
  assert.equal(body.statusSource,'TESTNET_RPC');
  if(name==='absent'){
   assert.equal(body.status,'NOT_FOUND');
   assert.equal(body.ledger,null);
   assert.equal(body.closedAtUtc,null);
  }else{
   assert.equal(body.status,name==='successful'?'SUCCESS':'FAILED');
   assert.equal(body.timeSource,'TESTNET_HORIZON_LEDGER');
   const ledgerResponse=await fetch(`${manifest.horizonUrl}/ledgers/${body.ledger}`,{signal:AbortSignal.timeout(15000)});
   assert.equal(ledgerResponse.status,200);
   const ledger=await ledgerResponse.json();
   assert.equal(body.closedAtUtc,new Date(ledger.closed_at).toISOString());
  }
  results[name]={hash,status:body.status,ledger:body.ledger,closedAtUtc:body.closedAtUtc,timeSource:body.timeSource};
 }
 const hosted=await fetch(`https://blind-signal-api.vercel.app/v1/transactions/${cases.successful}`,{signal:AbortSignal.timeout(30000),cache:'no-store'});
 assert.equal(hosted.status,200);
 const hostedBody=await hosted.json();
 assert.equal(hostedBody.status,results.successful.status);
 assert.equal(hostedBody.ledger,results.successful.ledger);
 assert.equal(hostedBody.closedAtUtc,results.successful.closedAtUtc);
 const evidence={checkedAtUtc:new Date().toISOString(),network:'Stellar Testnet',deploymentId:manifest.deploymentId,source:'LOCAL_API_AND_HOSTED_API_WITH_LIVE_RPC_AND_HORIZON',results,hostedStatus:hosted.status,hostedMatchedLocal:true,passed:true};
 writeFileSync('docs/evidence/ui/transaction-close-time-2026-12-18.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}finally{await app.close();}
