import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const url='https://github.com/zoefunds/Blind-Signal/releases/download/phase0-artifacts-v1/blindsignal-phase0-artifacts.tar.gz';
const expected='0c29c082dc3c6006de08f7430938c2374a6ef9884809847febe9531394ae9166';
const local='circuits/artifacts/blindsignal-phase0-artifacts.tar.gz';
let bytes;
if(existsSync(local))bytes=readFileSync(local);
else {const response=await fetch(url,{signal:AbortSignal.timeout(180000)});if(!response.ok)throw new Error(`ARTIFACT_DOWNLOAD_FAILED:${response.status}`);bytes=Buffer.from(await response.arrayBuffer());}
if(createHash('sha256').update(bytes).digest('hex')!==expected)throw new Error('ARTIFACT_ARCHIVE_HASH_MISMATCH');
mkdirSync('circuits/build',{recursive:true});writeFileSync('/tmp/blindsignal-artifacts.tar.gz',bytes);
execFileSync('tar',['-xzf','/tmp/blindsignal-artifacts.tar.gz','-C','circuits/build'],{stdio:'inherit'});
const manifest=JSON.parse(readFileSync('circuits/artifacts.manifest.json','utf8'));
for(const [path,digest] of Object.entries(manifest.files))if(createHash('sha256').update(readFileSync(`circuits/build/${path}`)).digest('hex')!==digest)throw new Error(`ARTIFACT_FILE_HASH_MISMATCH:${path}`);
console.log('Pinned public proving artifacts verified');
