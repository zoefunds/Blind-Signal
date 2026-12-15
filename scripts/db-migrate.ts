import {readFileSync} from 'node:fs';
import {database,deployment} from '../apps/api/src/runtime.js';
const sql=database();
await sql.begin(async tx=>{
  await tx.unsafe(readFileSync('apps/api/migrations/0001_public_read_model.sql','utf8'));
  await tx`INSERT INTO deployments(id,manifest) VALUES (${deployment.deploymentId},${tx.json(deployment as any)}) ON CONFLICT(id) DO UPDATE SET manifest=EXCLUDED.manifest`;
});
await sql.end();console.log('Public read model migration applied');
