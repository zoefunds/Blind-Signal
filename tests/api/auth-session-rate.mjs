import assert from 'node:assert/strict';

// A navigation reload checks the saved session. Those reads must not consume
// the low auth-attempt quota reserved for challenge and signature verification.
const base=process.env.TEST_API_ORIGIN??'http://127.0.0.1:3042';
const statuses=[];
for(let index=0;index<20;index++){
 const response=await fetch(base+'/v1/auth/session');
 statuses.push(response.status);
 assert.equal(response.status,401,`session read ${index+1} must require auth, not hit challenge rate limit`);
}
console.log(JSON.stringify({base,sessionReads:statuses.length,allUnauthorizedWithoutCookie:true,rateLimited:false,passed:true}));
