import {z} from 'zod';
export const Id=z.string().regex(/^[1-9][0-9]{0,19}$/).refine(s=>/^[1-9][0-9]{0,19}$/.test(s)&&BigInt(s)<=18446744073709551615n);
export const Atomic=z.string().regex(/^[1-9][0-9]{0,15}$/).refine(s=>/^[1-9][0-9]{0,15}$/.test(s)&&BigInt(s)<=1_000_000_000_000_000n);
export const AddressSchema=z.string().regex(/^[GC][A-Z2-7]{55}$/);
export const Hash=z.string().regex(/^[0-9a-f]{64}$/);
export const FIELD=21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const Field=z.string().regex(/^(0|[1-9][0-9]*)$/).refine(s=>/^(0|[1-9][0-9]*)$/.test(s)&&BigInt(s)<FIELD);
export const AgentObjective=z.strictObject({
  type:z.enum(['inventory','revenue']),
  vaultId:Id,
  templateId:z.union([z.literal(1),z.literal(2)]),
  scopeTag:Hash.refine(value=>BigInt(`0x${value}`)<FIELD),
  threshold:Id,
  maxPriceAtomic:Atomic,
  maxSteps:z.number().int().min(1).max(6),
  maxTimeSeconds:z.number().int().min(30).max(900),
  allowedServiceIds:z.array(Id).min(1).max(6).refine(ids=>ids.every((id,index)=>index===0||BigInt(ids[index-1])<BigInt(id))),
});
export type AgentObjective=z.infer<typeof AgentObjective>;
export function parseMoney(value:string):bigint{
  if(!/^(0|[1-9][0-9]*)(\.[0-9]{1,7})?$/.test(value))throw new Error('INVALID_MONEY');
  const [whole,fraction='']=value.split('.');const n=BigInt(whole)*10_000_000n+BigInt(fraction.padEnd(7,'0'));
  if(n<=0n||n>1_000_000_000_000_000n)throw new Error('INVALID_MONEY');return n;
}
export function formatMoney(n:bigint):string{if(n<0n)throw new Error('INVALID_MONEY');return `${n/10_000_000n}.${(n%10_000_000n).toString().padStart(7,'0').replace(/0+$/,'')||'00'}`;}
export function wire(value:unknown):any{
  if(typeof value==='bigint')return value.toString();
  if(value instanceof Date)return value.toISOString();
  if(value instanceof Uint8Array)return {$bytes:Array.from(value,b=>b.toString(16).padStart(2,'0')).join('')};
  if(Array.isArray(value))return value.map(wire);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,wire(v)]));return value;
}
export function unWire(value:any):any{
  if(Array.isArray(value))return value.map(unWire);
  if(value&&typeof value==='object'){
    if(Object.keys(value).length===1&&typeof value.$bytes==='string'&&/^(?:[0-9a-f]{2})*$/.test(value.$bytes))return Uint8Array.from(value.$bytes.match(/../g)??[],(b:string)=>parseInt(b,16));
    if(['__proto__','constructor','prototype'].some(k=>Object.hasOwn(value,k)))throw new Error('INVALID_OBJECT');
    return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,unWire(v)]));
  }return value;
}
export function canonicalJson(value:unknown):string{
  if(Array.isArray(value))return `[${value.map(canonicalJson).join(',')}]`;
  if(value&&typeof value==='object')return `{${Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
