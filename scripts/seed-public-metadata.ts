import {readFile} from 'node:fs/promises';
import {database,digest} from '../apps/api/src/runtime.js';
const sql=database();
try{const fixtures=JSON.parse(await readFile(new URL('../fixtures/services.json',import.meta.url),'utf8'));for(const f of fixtures){if(digest(f.metadataCanonical)!==f.metadataHash)throw new Error('METADATA_HASH_MISMATCH');await sql`INSERT INTO public_metadata(hash,owner,canonical,data) VALUES(${f.metadataHash},${f.provider},${f.metadataCanonical},${sql.json(f.metadata)}) ON CONFLICT DO NOTHING`;}console.log('Verified public service metadata imported');}finally{await sql.end();}
