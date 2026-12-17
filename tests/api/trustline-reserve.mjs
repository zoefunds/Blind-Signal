import assert from 'node:assert/strict';
import {trustlineReserve,xlmStroops} from '../../apps/api/src/reserve.ts';

const base={xlmBalance:'2.0000000',sellingLiabilities:'0.0000000',subentryCount:0,sponsoringCount:0,sponsoredCount:0,baseReserveStroops:5000000,feeStroops:1000,ledger:6299395};
const ready=trustlineReserve(base);
assert.equal(ready.currentMinimumStroops,'10000000');
assert.equal(ready.spendableStroops,'10000000');
assert.equal(ready.requiredStroops,'5001000');
assert.equal(ready.shortfallStroops,'0');
assert.equal(ready.canCreateTrustline,true);

const feeShort=trustlineReserve({...base,xlmBalance:'1.5000000'});
assert.equal(feeShort.shortfallStroops,'1000');
assert.equal(feeShort.canCreateTrustline,false);
const sponsored=trustlineReserve({...base,xlmBalance:'1.5000000',sponsoredCount:1});
assert.equal(sponsored.currentMinimumStroops,'5000000');
assert.equal(sponsored.canCreateTrustline,true);
const sponsoredOthers=trustlineReserve({...base,xlmBalance:'2.0000000',sponsoringCount:2});
assert.equal(sponsoredOthers.currentMinimumStroops,'20000000');
assert.equal(sponsoredOthers.canCreateTrustline,false);
const liabilities=trustlineReserve({...base,xlmBalance:'1.6000000',sellingLiabilities:'0.2000000'});
assert.equal(liabilities.shortfallStroops,'1001000');
assert.equal(liabilities.canCreateTrustline,false);
assert.equal(xlmStroops('0.0000001'),1n);
for(const bad of ['-1','1.00000001','1e7','01','1.','NaN'])assert.throws(()=>xlmStroops(bad));
assert.throws(()=>trustlineReserve({...base,subentryCount:-1}));
assert.throws(()=>trustlineReserve({...base,baseReserveStroops:0}));
console.log(JSON.stringify({cases:['ready','fee shortfall','sponsored account','sponsoring other entries','selling liabilities','canonical decimal rejection','invalid reserve parameters'],passed:true}));
