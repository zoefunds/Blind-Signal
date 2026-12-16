import {statSync} from 'node:fs';
const page=statSync(new URL('../provider-public/index.html',import.meta.url));
if(!page.isFile()||page.size===0)throw new Error('PROVIDER_PUBLIC_OUTPUT_MISSING');
console.log('Provider daemon static output verified');
