import assert from 'node:assert/strict';
import {Account,Asset,Keypair,Operation,TransactionBuilder} from '@stellar/stellar-sdk';
import {isHorizonBadSequence,isHorizonNotFound,savedTrustline,sequenceConsumed,verifiedTrustlineEnvelope} from '../../apps/web/lib/trustline-intent.ts';
import manifest from '../../deployments/testnet.json' with {type:'json'};

const signer=Keypair.random();
const account=new Account(signer.publicKey(),'1');
function signed(operations,passphrase=manifest.networkPassphrase){
  const builder=new TransactionBuilder(account,{fee:'1000',networkPassphrase:passphrase});
  for(const operation of operations)builder.addOperation(operation);
  const tx=builder.setTimeout(120).build();
  tx.sign(signer);
  return {xdr:tx.toXDR(),hash:Buffer.from(tx.hash()).toString('hex')};
}
const official=Operation.changeTrust({asset:new Asset('USDC',manifest.asset.issuer)});
const valid=signed([official]);
assert.equal(Buffer.from(verifiedTrustlineEnvelope(valid.xdr,valid.hash,signer.publicKey()).hash()).toString('hex'),valid.hash);
assert.deepEqual(savedTrustline(JSON.stringify({hash:valid.hash,signedXdr:valid.xdr})),{hash:valid.hash,signedXdr:valid.xdr});
assert.deepEqual(savedTrustline(valid.hash),{hash:valid.hash,signedXdr:null});
assert.equal(savedTrustline('not a transaction'),null);
assert.equal(isHorizonNotFound({name:'NotFoundError'}),true);
assert.equal(isHorizonNotFound({response:{status:404}}),true);
assert.equal(isHorizonNotFound({message:'Not Found'}),true);
assert.equal(isHorizonNotFound({name:'NetworkError'}),false);
assert.equal(isHorizonBadSequence({response:{status:400,data:{extras:{result_codes:{transaction:'tx_bad_seq'}}}}}),true);
assert.equal(isHorizonBadSequence({response:{status:400,data:{extras:{result_codes:{transaction:'tx_insufficient_fee'}}}}}),false);
assert.equal(sequenceConsumed('27013772333809664','1'),true);
assert.equal(sequenceConsumed('2','2'),true);
assert.equal(sequenceConsumed('1','2'),false);
assert.throws(()=>sequenceConsumed('not a sequence','2'),/Invalid/);
assert.throws(()=>verifiedTrustlineEnvelope(valid.xdr,'0'.repeat(64),signer.publicKey()),/hash/);
assert.throws(()=>verifiedTrustlineEnvelope(valid.xdr,valid.hash,Keypair.random().publicKey()),/account/);
const spoof=signed([Operation.changeTrust({asset:new Asset('USDC',signer.publicKey())})]);
assert.throws(()=>verifiedTrustlineEnvelope(spoof.xdr,spoof.hash,signer.publicKey()),/official/);
const extra=signed([official,Operation.manageData({name:'extra',value:'1'})]);
assert.throws(()=>verifiedTrustlineEnvelope(extra.xdr,extra.hash,signer.publicKey()),/account/);
const wrongNetwork=signed([official],'Public Global Stellar Network ; September 2015');
assert.throws(()=>verifiedTrustlineEnvelope(wrongNetwork.xdr,wrongNetwork.hash,signer.publicKey()),/hash/);
console.log('Trustline recovery intent checks passed; no network or wallet was used.');
