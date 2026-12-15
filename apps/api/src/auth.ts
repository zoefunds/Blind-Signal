import {randomBytes,timingSafeEqual} from 'node:crypto';
import {Keypair} from '@stellar/stellar-sdk';
import {z} from 'zod';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {deployment,digest,type Database} from './runtime.js';
import {NETWORK} from '../../../packages/config/src/index.js';
export const origin=process.env.APP_ORIGIN??'http://localhost:3000';
const origins=new Set([origin,...(process.env.EXTRA_ORIGINS??'').split(',').filter(Boolean)]);
const cookieName=origin.startsWith('https:')?'__Host-blindsignal':'blindsignal_dev';
export function checkOrigin(req:FastifyRequest){if(req.headers.origin&&!origins.has(req.headers.origin))throw Object.assign(new Error('ORIGIN_DENIED'),{statusCode:403});}
export function allowedOrigin(o:string|undefined){return !!o&&origins.has(o);}
const challengeMessage=(address:string,nonce:string,issued:string,expires:string)=>JSON.stringify({app:'BlindSignal',version:1,domain:origin,audience:'BlindSignal API',deploymentId:deployment.deploymentId,network:NETWORK,address,nonce,issuedAt:issued,expiresAt:expires});
export async function session(sql:Database,req:FastifyRequest,mutation=false){
  const cookie=req.headers.cookie?.split(';').map(p=>p.trim()).find(p=>p.startsWith(`${cookieName}=`))?.slice(cookieName.length+1);
  const bearer=req.headers.authorization?.startsWith('Bearer ')?req.headers.authorization.slice(7):undefined;
  const token=bearer??cookie;if(!token||!/^[a-f0-9]{64}$/.test(token))throw Object.assign(new Error('AUTH_REQUIRED'),{statusCode:401});
  const [s]=await sql`SELECT address,csrf_hash FROM sessions WHERE token_hash=${digest(token)} AND deployment_id=${deployment.deploymentId} AND expires_at>now()`;
  if(!s)throw Object.assign(new Error('SESSION_EXPIRED'),{statusCode:401});
  if(mutation){checkOrigin(req);if(!bearer){const csrf=req.headers['x-csrf-token'];if(typeof csrf!=='string'||digest(csrf)!==s.csrf_hash)throw Object.assign(new Error('CSRF_DENIED'),{statusCode:403});}}
  return {address:s.address as string,tokenHash:digest(token)};
}
export function authRoutes(app:FastifyInstance,sql:Database){
  app.post('/v1/auth/challenge',async(req)=>{
    checkOrigin(req);const {address}=z.object({address:z.string().regex(/^G[A-Z2-7]{55}$/)}).strict().parse(req.body);Keypair.fromPublicKey(address);
    const nonce=randomBytes(32).toString('hex'),issued=new Date(),expires=new Date(Date.now()+300000);
    await sql`INSERT INTO wallet_challenges(nonce_hash,address,deployment_id,domain,issued_at,expires_at) VALUES(${digest(nonce)},${address},${deployment.deploymentId},${origin},${issued},${expires})`;
    return {nonce,message:challengeMessage(address,nonce,issued.toISOString(),expires.toISOString()),expiresAt:expires.toISOString(),scheme:'SEP-53'};
  });
  app.post('/v1/auth/verify',async(req,reply)=>{
    checkOrigin(req);const body=z.object({nonce:z.string().regex(/^[a-f0-9]{64}$/),signature:z.string().max(128),address:z.string().regex(/^G[A-Z2-7]{55}$/),client:z.enum(['browser','cli']).default('browser')}).strict().parse(req.body);
    const [row]=await sql`SELECT * FROM wallet_challenges WHERE nonce_hash=${digest(body.nonce)} AND expires_at>now() AND deployment_id=${deployment.deploymentId} AND address=${body.address}`;
    if(!row||row.domain!==origin)throw Object.assign(new Error('CHALLENGE_INVALID'),{statusCode:401});
    const message=challengeMessage(body.address,body.nonce,new Date(row.issued_at).toISOString(),new Date(row.expires_at).toISOString());
    const sig=Buffer.from(body.signature,'base64');
    const valid=sig.length===64&&Keypair.fromPublicKey(body.address).verify(Buffer.from(digest(Buffer.concat([Buffer.from('Stellar Signed Message:\n'),Buffer.from(message)])),'hex'),sig);
    if(!valid)throw Object.assign(new Error('SIGNATURE_INVALID'),{statusCode:401});
    const token=randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex');
    await sql.begin(async tx=>{
      const used=await tx`DELETE FROM wallet_challenges WHERE nonce_hash=${digest(body.nonce)} AND expires_at>now() RETURNING nonce_hash`;if(used.length!==1)throw Object.assign(new Error('CHALLENGE_REPLAY'),{statusCode:401});
      await tx`INSERT INTO sessions(token_hash,address,deployment_id,csrf_hash,expires_at) VALUES(${digest(token)},${body.address},${deployment.deploymentId},${digest(csrf)},now()+interval '8 hours')`;
    });
    reply.header('Cache-Control','no-store');
    if(body.client==='browser')reply.header('Set-Cookie',`${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${origin.startsWith('https:')?'; Secure':''}`);
    return {address:body.address,csrfToken:csrf,...(body.client==='cli'?{token}:{})};
  });
  app.get('/v1/auth/session',async(req,reply)=>{reply.header('Cache-Control','no-store');return {address:(await session(sql,req)).address};});
  app.post('/v1/auth/logout',async(req,reply)=>{const s=await session(sql,req,true);await sql`DELETE FROM sessions WHERE token_hash=${s.tokenHash}`;reply.header('Set-Cookie',`${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${origin.startsWith('https:')?'; Secure':''}`);return {loggedOut:true};});
}
