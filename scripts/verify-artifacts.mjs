import { readFileSync } from 'node:fs';
import { hash } from '../packages/zk/encoding.mjs';
const manifest = JSON.parse(readFileSync('circuits/artifacts.manifest.json'));
for (const [path, digest] of Object.entries(manifest.files)) {
  if (hash(readFileSync(`circuits/build/${path}`)) !== digest) throw new Error(`ARTIFACT_MISMATCH:${path}`);
}
console.log('All',Object.keys(manifest.files).length,'pinned artifact hashes verified');
