import { readFileSync, writeFileSync } from 'node:fs';
import { openapiDocument } from '../apps/api/src/openapi.ts';
const path = 'docs/openapi.json';
const content = JSON.stringify(openapiDocument, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(path, 'utf8') !== content) throw new Error('OPENAPI_DOCUMENT_STALE: run pnpm api:spec');
  console.log('OpenAPI artifact matches source.');
} else {
  writeFileSync(path, content);
  console.log('Wrote docs/openapi.json');
}
