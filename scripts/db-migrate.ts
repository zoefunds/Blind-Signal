import {readFileSync,readdirSync} from 'node:fs';
import {database,deployment} from '../apps/api/src/runtime.js';
const sql=database();
await sql.begin(async tx=>{
  for(const file of readdirSync('apps/api/migrations').filter(f=>f.endsWith('.sql')).sort()) await tx.unsafe(readFileSync(`apps/api/migrations/${file}`,'utf8')); 
  await tx`INSERT INTO deployments(id,manifest) VALUES (${deployment.deploymentId},${tx.json(deployment as any)}) ON CONFLICT(id) DO UPDATE SET manifest=EXCLUDED.manifest`;
});
await sql.end();console.log('Public read model migration applied');
