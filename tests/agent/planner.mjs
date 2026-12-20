import assert from 'node:assert/strict';
import {selectAgentQuote} from '../../packages/agent/src/planner.ts';

const scope=Uint8Array.from({length:32},()=>1),otherScope=Uint8Array.from({length:32},()=>2);
const scopeTag=Buffer.from(scope).toString('hex');
const vault={id:17n,owner:'owner',agent:'agent',allowed:[1n,2n,3n,4n],available:5_000_000n,pending:0n,per_job_max:5_000_000n,gross_cap:5_000_000n,gross_reserved_ever:0n,expires_at:9_999_999_999n,revoked:false};
const service=(id,price,tag=scope)=>({id:BigInt(id),active:true,scope_tag:tag,terms:{template_id:1,thresholds:[500n],price:BigInt(price)}});
const services=new Map([[1n,service(1,5_000_000)],[2n,service(2,4_000_000)],[3n,service(3,3_000_000)],[4n,service(4,1_000_000,otherScope)]]);
const quoted=[];
const client={
 getService:async id=>services.get(id),
 quote:async(id,threshold)=>{quoted.push(String(id));if(id===3n)throw new Error('SNAPSHOT_TOO_OLD');const s=services.get(id);return {service_id:id,template_id:1,scope_tag:s.scope_tag,threshold,price:s.terms.price,snapshot_version:8n,root:scope,valid_until:BigInt(Math.floor(Date.now()/1000)+120)};}
};
const objective={type:'inventory',vaultId:'17',templateId:1,scopeTag,threshold:'500',maxPriceAtomic:'5000000',maxSteps:6,maxTimeSeconds:300,allowedServiceIds:['1','2','3','4']};
const chosen=await selectAgentQuote(client,vault,objective);
assert.equal(chosen.serviceId,2n);assert.equal(chosen.steps,2);assert.deepEqual(quoted,['3','2']);
await assert.rejects(()=>selectAgentQuote(client,vault,{...objective,maxSteps:1}),/NO_POLICY_COMPLIANT_SERVICE/);
await assert.rejects(()=>selectAgentQuote(client,vault,{...objective,maxPriceAtomic:'2000000'}),/NO_POLICY_COMPLIANT_SERVICE/);
await assert.rejects(()=>selectAgentQuote(client,vault,{...objective,allowedServiceIds:['1','9']}),/AGENT_POLICY_DENIED/);
await assert.rejects(()=>selectAgentQuote(client,vault,{...objective,threshold:'1000'}),/NO_POLICY_COMPLIANT_SERVICE/);
await assert.rejects(()=>selectAgentQuote(client,vault,{...objective,type:'revenue'}),/AGENT_POLICY_DENIED/);
await assert.rejects(()=>selectAgentQuote(client,vault,objective,Date.now()-301_000),/AGENT_TIME_LIMIT/);
await assert.rejects(()=>selectAgentQuote(client,{...vault,gross_reserved_ever:5_000_000n},objective),/AGENT_POLICY_DENIED/);
console.log(JSON.stringify({cheapestFreshServiceId:'2',staleCheaperServiceSkipped:true,stableStepBound:true,negativeCases:7,signatures:0,broadcasts:0,passed:true}));
