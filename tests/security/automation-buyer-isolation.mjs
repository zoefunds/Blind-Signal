import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {identity,horizon,USDC} from '../../scripts/testnet-lib.mjs';

const legacy=JSON.parse(readFileSync('private/legacy-buyer.enc.json','utf8')).publicKey;
const buyer=identity('buyer').publicKey();
assert.notEqual(buyer,legacy,'Automation buyer must differ from the installed-wallet address');
assert.throws(()=>identity('legacy-buyer'),/LEGACY_BUYER_LOCAL_SIGNING_DISABLED/);
const account=await horizon.loadAccount(buyer);
const trustline=account.balances.find(balance=>balance.asset_code===USDC.code&&balance.asset_issuer===USDC.issuer);
assert(trustline,'Automation buyer needs the official Testnet USDC trustline');
const atomic=BigInt(trustline.balance.replace('.',''));
assert(atomic>=5_000_000n,'Automation buyer needs at least 0.50 official Testnet USDC');
console.log(JSON.stringify({network:'Stellar Testnet',installedWalletAddress:legacy,automationBuyer:buyer,distinct:true,legacyLocalSigningDisabled:true,officialUsdcBalance:trustline.balance,passed:true}));
