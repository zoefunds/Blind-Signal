import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const output=execFileSync(resolve(root,'node_modules/.bin/oxlint'),[
  '--format','json','--ignore-pattern','packages/contracts/src/client.ts',
  'apps','packages','scripts','tests'
],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
const diagnostics=JSON.parse(output).diagnostics;
const signature=d=>`${d.filename}|${d.code}|${d.message}`;
const observed=diagnostics.filter(d=>d.code==='eslint(no-unused-vars)').map(signature).sort();
const baseline=JSON.parse(readFileSync(resolve(root,'scripts/unused-vars-baseline.json'),'utf8'));
const unexpected=diagnostics.filter(d=>d.code!=='eslint(no-unused-vars)');
if(unexpected.length||JSON.stringify(observed)!==JSON.stringify(baseline)){
  for(const d of unexpected)console.error(`${d.filename}:${d.labels?.[0]?.span?.line??'?'} ${d.code}: ${d.message}`);
  if(JSON.stringify(observed)!==JSON.stringify(baseline))console.error(`UNUSED_VARIABLE_BASELINE_CHANGED: expected ${baseline.length}, found ${observed.length}; review and update the baseline deliberately`);
  process.exitCode=1;
}else console.log(`Lint passed; ${baseline.length} existing unused-variable findings tracked in baseline`);
