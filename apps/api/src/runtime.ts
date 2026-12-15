import postgres from 'postgres';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {BlindSignalClient} from '../../../packages/sdk/src/index.js';
import {parseDeployment} from '../../../packages/config/src/index.js';
export const deployment=parseDeployment(JSON.parse(readFileSync(new URL('../../../deployments/testnet.json',import.meta.url),'utf8')));
export const chain=new BlindSignalClient(deployment);
export function database(){const url=process.env.DATABASE_URL;if(!url)throw new Error('DATABASE_URL_REQUIRED');return postgres(url,{max:3,idle_timeout:10,connect_timeout:10,prepare:false});}
export const digest=(bytes:string|Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
export type Database=ReturnType<typeof database>;
