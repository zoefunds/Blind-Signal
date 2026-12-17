import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const version='30.0.1';
const releases={
  'darwin-arm64':['aarch64-apple-darwin','53e126c7be4ec096809a44cececdc7dee5131f261f3c8b85bdafb98053556d55','f13fb2ead21d77ebcb9443f456f2e3815f00153023296a9f31877d24fb4b3120'],
  'darwin-x64':['x86_64-apple-darwin','46a11bfaa1dce67f75f024594aaea04ee69c50407ea5663891e52fa107568acf','c18ac76d41e81ed3291a45998b56125c10462d873f1bb75c10251ef6e0a8a2cc'],
  'linux-arm64':['aarch64-unknown-linux-gnu','145785bb4bfd9711a7af1b4cf13a38ae31034421401a5fed061be35baf01373a','27487d36fdba5cf533f73bcdf479d12f28cab85bca8c4a8190abacf5f40a8835'],
  'linux-x64':['x86_64-unknown-linux-gnu','48c70074020e09af0a3ebbd2bf62d53c9aec47935e49a112d3cd90fb4e37658f','d161f7cacee3c45df32b030e5af40158974cc346d277398e0d48bfa1f5ac367c'],
};
const target=releases[`${process.platform}-${process.arch}`];
if(!target)throw new Error(`UNSUPPORTED_STELLAR_CLI_PLATFORM:${process.platform}-${process.arch}`);
const root=resolve(import.meta.dirname,'..');
const toolsDir=join(root,'.tools');
const binary=join(toolsDir,'stellar');
function checkVersion(){
  if(createHash('sha256').update(readFileSync(binary)).digest('hex')!==target[2])throw new Error('STELLAR_CLI_BINARY_HASH_MISMATCH');
  const result=spawnSync(binary,['--version'],{encoding:'utf8'});
  if(result.error)throw new Error(`STELLAR_CLI_EXEC_FAILED:${result.error.code??'UNKNOWN'}`);
  if(result.status!==0)throw new Error(`STELLAR_CLI_RUNTIME_UNAVAILABLE:${result.stderr.trim().slice(0,240)}`);
  if(!result.stdout.startsWith(`stellar ${version} `))throw new Error('STELLAR_CLI_VERSION_MISMATCH');
}
if(existsSync(binary)){
  checkVersion();
  console.log(`Stellar CLI ${version} verified`);
}else{
  mkdirSync(toolsDir,{recursive:true});
  const [triple,expected]=target;
  const url=`https://github.com/stellar/stellar-cli/releases/download/v${version}/stellar-cli-${version}-${triple}.tar.gz`;
  const response=await fetch(url);
  if(!response.ok)throw new Error(`STELLAR_CLI_DOWNLOAD_FAILED:${response.status}`);
  const archive=Buffer.from(await response.arrayBuffer());
  if(createHash('sha256').update(archive).digest('hex')!==expected)throw new Error('STELLAR_CLI_ARCHIVE_HASH_MISMATCH');
  const temp=mkdtempSync(join(toolsDir,'stellar-install-'));
  try{
    const path=join(temp,'cli.tar.gz');
    writeFileSync(path,archive);
    const extracted=spawnSync('tar',['-xzf',path,'-C',temp,'stellar'],{stdio:'pipe'});
    if(extracted.error||extracted.status!==0)throw new Error('STELLAR_CLI_ARCHIVE_INVALID');
    const installed=join(temp,'stellar');
    if(!readFileSync(installed).length)throw new Error('STELLAR_CLI_BINARY_EMPTY');
    chmodSync(installed,0o755);
    renameSync(installed,binary);
    checkVersion();
    console.log(`Stellar CLI ${version} installed from pinned ${triple} archive`);
  }finally{rmSync(temp,{recursive:true,force:true});}
}
