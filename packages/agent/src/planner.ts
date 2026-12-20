import type {BlindSignalClient} from '../../sdk/src/index.ts';
import {hex} from '../../sdk/src/index.ts';
import {AgentObjective,type AgentObjective as Objective} from '../../schemas/src/index.ts';
import type {Vault} from '../../contracts/src/types.ts';

// The owner objective narrows the on-chain vault. Service reads are sorted by
// price and ID; maxSteps bounds live quote attempts, including stale quotes.
export async function selectAgentQuote(
 client:Pick<BlindSignalClient,'getService'|'quote'>,
 vault:Vault,
 rawObjective:unknown,
 startedAtMs=Date.now(),
){
 const objective:Objective=AgentObjective.parse(rawObjective);
 if(objective.vaultId!==String(vault.id)||
    objective.templateId!==(objective.type==='inventory'?1:2)||
    objective.allowedServiceIds.some(id=>!vault.allowed.includes(BigInt(id)))||
    BigInt(objective.maxPriceAtomic)>vault.per_job_max||
    vault.revoked||vault.available<=0n||vault.gross_reserved_ever>=vault.gross_cap)throw new Error('AGENT_POLICY_DENIED');
 const deadlineMs=startedAtMs+objective.maxTimeSeconds*1000;
 const time=()=>{if(Date.now()+5_000>=deadlineMs)throw new Error('AGENT_TIME_LIMIT');};
 const candidates=[];
 for(const id of objective.allowedServiceIds){
  time();
  const service=await client.getService(BigInt(id));
  if(!service.active||service.terms.template_id!==objective.templateId||
     hex(service.scope_tag)!==objective.scopeTag||
     !service.terms.thresholds.includes(BigInt(objective.threshold))||
     service.terms.price>BigInt(objective.maxPriceAtomic)||
     service.terms.price>vault.per_job_max||
     service.terms.price>vault.available||
     vault.gross_reserved_ever+service.terms.price>vault.gross_cap)continue;
  candidates.push(service);
 }
 candidates.sort((a,b)=>a.terms.price<b.terms.price?-1:a.terms.price>b.terms.price?1:a.id<b.id?-1:a.id>b.id?1:0);
 let steps=0;
 for(const service of candidates){
  if(steps>=objective.maxSteps)break;
  time();steps++;
  try{
   const quote=await client.quote(service.id,BigInt(objective.threshold));
   if(quote.service_id!==service.id||quote.template_id!==objective.templateId||
      hex(quote.scope_tag)!==objective.scopeTag||quote.threshold!==BigInt(objective.threshold)||
      quote.price>BigInt(objective.maxPriceAtomic)||quote.price>vault.per_job_max||
      quote.price>vault.available||vault.gross_reserved_ever+quote.price>vault.gross_cap)continue;
   return {objective,serviceId:service.id,quote,steps};
  }catch(error){
   if(error instanceof Error&&['SNAPSHOT_TOO_OLD','SERVICE_INACTIVE','THRESHOLD_NOT_ALLOWED'].includes(error.message))continue;
   throw error;
  }
 }
 throw new Error('NO_POLICY_COMPLIANT_SERVICE');
}
