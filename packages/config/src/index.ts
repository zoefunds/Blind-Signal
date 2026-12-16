import { z } from 'zod';
import { Asset, Networks } from '@stellar/stellar-sdk';
export const NETWORK=Networks.TESTNET;
export const RPC_URL='https://soroban-testnet.stellar.org';
export const HORIZON_URL='https://horizon-testnet.stellar.org';
export const ISSUER='GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
export const USDC=new Asset('USDC',ISSUER);
export const SAC=USDC.contractId(NETWORK);
const hex=z.string().regex(/^[0-9a-f]{64}$/);
const address=z.string().regex(/^C[A-Z2-7]{55}$/);
export const ManifestSchema=z.object({
  schemaVersion:z.literal(1),network:z.literal('testnet'),networkPassphrase:z.literal(NETWORK),
  networkPassphraseHash:hex,deploymentId:hex,protocolVersion:z.number().int().min(25),
  rpcUrl:z.literal(RPC_URL),horizonUrl:z.literal(HORIZON_URL),deploymentLedger:z.number().int().positive(),
  protocolId:address,verifierId:address,protocolWasmSha256:hex,verifierWasmSha256:hex,vkHash:hex,
  circuit:z.literal('threshold_sum_v1'),circuitVersion:z.literal(1),feeBps:z.literal(200),
  treasury:z.string().regex(/^G[A-Z2-7]{55}$/),readSource:z.string().regex(/^G[A-Z2-7]{55}$/),
  asset:z.object({code:z.literal('USDC'),issuer:z.literal(ISSUER),sac:z.literal(SAC),decimals:z.literal(7)}),
  publicDemoServiceIds:z.array(z.string().regex(/^[1-9][0-9]*$/)),
  demoTimeoutServiceId:z.string().regex(/^[1-9][0-9]*$/).optional(),
}).passthrough();
export type Deployment=z.infer<typeof ManifestSchema>;
export function parseDeployment(input:unknown):Deployment{return ManifestSchema.parse(input);}
