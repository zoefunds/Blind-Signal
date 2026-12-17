import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const wasm=join(root,'contracts/target/wasm32v1-none/release/blindsignal_protocol.wasm');
const manifest=JSON.parse(readFileSync(join(root,'deployments/testnet.json'),'utf8'));
if(manifest.network!=='testnet'||manifest.networkPassphrase!=='Test SDF Network ; September 2015')throw new Error('TESTNET_MANIFEST_REQUIRED');
const hash=createHash('sha256').update(readFileSync(wasm)).digest('hex');
if(hash!==manifest.protocolWasmSha256)throw new Error(`PROTOCOL_WASM_HASH_MISMATCH: ${hash}`);
const dir=mkdtempSync(join(tmpdir(),'blindsignal-bindings-'));
try{
  execFileSync(join(root,'node_modules/.bin/stellar-contract-bindings-typescript'),[
    '--wasm',wasm,'--output-dir',dir,'--contract-name','BlindSignalProtocol','--overwrite'
  ],{stdio:'pipe'});
  for(const name of ['client.ts','types.ts','index.ts']){
    const output=join(root,'packages/contracts/src',name);
    // Local TS source uses explicit .ts imports; the generator targets emitted .js.
    const generated=readFileSync(join(dir,'src',name),'utf8').replaceAll('./types.js','./types.ts').replaceAll('./client.js','./client.ts');
    if(process.argv.includes('--check')){
      if(readFileSync(output,'utf8')!==generated)throw new Error(`BINDING_DRIFT:${name}`);
    }else writeFileSync(output,generated);
  }
  console.log(JSON.stringify({checked:process.argv.includes('--check'),wasmSha256:hash,files:3}));
}finally{rmSync(dir,{recursive:true,force:true});}
