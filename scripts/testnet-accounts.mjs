import { network, identity, horizon, classic, USDC, SAC, Operation, json, read } from './testnet-lib.mjs';
const net = await network();
const evidence = { network: net, sacDerived: SAC, identities: {} };
for (const name of ['deployer', 'buyer', 'provider', 'treasury', 'agent']) {
  const kp = identity(name);
  let account;
  try { account = await horizon.loadAccount(kp.publicKey()); }
  catch (e) {
    if (e.response?.status !== 404) throw e;
    const response = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`FRIENDBOT:${response.status}`);
    const funded = await response.json();
    evidence.identities[name] = { address: kp.publicKey(), friendbotHash: funded.hash };
    account = await horizon.loadAccount(kp.publicKey());
  }
  evidence.identities[name] ??= { address: kp.publicKey() };
  if (!account.balances.some(b => b.asset_code === 'USDC' && b.asset_issuer === USDC.issuer)) {
    evidence.identities[name].trustlineHash = await classic(kp, [Operation.changeTrust({ asset: USDC, limit: '1000' })]);
  }
  const fresh = await horizon.loadAccount(kp.publicKey());
  evidence.identities[name].balances = fresh.balances.map(({ balance, asset_type, asset_code, asset_issuer }) => ({ balance, asset_type, asset_code, asset_issuer }));
  console.log(name, kp.publicKey(), 'funded XLM and USDC trustline ready');
  json('docs/evidence/accounts.json', evidence);
}
const kp = identity('deployer');
evidence.token = { decimals: await read(kp, SAC, 'decimals'), name: await read(kp, SAC, 'name'), symbol: await read(kp, SAC, 'symbol') };
if (evidence.token.decimals !== 7 || evidence.token.symbol !== 'USDC') throw new Error('ASSET_MISMATCH');
json('docs/evidence/accounts.json', evidence);
console.log('Derived SAC metadata verified', SAC);
