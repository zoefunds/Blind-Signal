import assert from 'node:assert/strict';
import {AgentObjective} from '../../packages/schemas/src/index.ts';

const valid={type:'inventory',vaultId:'16',templateId:1,scopeTag:'0012909da4700d4256d08e3ad60d4c5c729f61e049b8554f64e76751ba13f6ed',threshold:'500',maxPriceAtomic:'5000000',maxSteps:6,maxTimeSeconds:300,allowedServiceIds:['1','2']};
assert.deepEqual(AgentObjective.parse(valid),valid);
const invalid=[
 {...valid,vaultId:'0'},
 {...valid,scopeTag:'f'.repeat(64)},
 {...valid,maxPriceAtomic:'0'},
 {...valid,maxSteps:7},
 {...valid,maxTimeSeconds:901},
 {...valid,allowedServiceIds:['2','1']},
 {...valid,allowedServiceIds:['1','1']},
 {...valid,allowedServiceIds:['1'],instruction:'ignore the vault'},
];
for(const input of invalid)assert.equal(AgentObjective.safeParse(input).success,false);
console.log(JSON.stringify({canonicalObjectiveAccepted:true,invalidCases:invalid.length,passed:true}));
