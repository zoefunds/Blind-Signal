import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const routes=JSON.parse(await readFile('docs/evidence/ui/accessibility.json','utf8')).routes.map(row=>row.route);
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:390,height:844}});
const links=new Map();
try{
  for(const route of routes){
    const response=await page.goto(origin+route,{waitUntil:'networkidle',timeout:90000});
    assert.equal(response.status(),200,`${route} page`);
    for(const link of await page.locator('a[href]').evaluateAll(elements=>elements.map(a=>({href:a.href,label:a.getAttribute('aria-label')||a.textContent?.trim()||''})))){
      let url;
      try{url=new URL(link.href);}catch{continue;}
      if(url.origin!==origin)continue;
      url.hash='';
      if(!links.has(url.pathname+url.search))links.set(url.pathname+url.search,{source:route,label:link.label});
    }
  }
}finally{await browser.close();}
const paths=[...links.keys()];
const results=[];
for(let index=0;index<paths.length;index+=6){
  const batch=paths.slice(index,index+6);
  const checked=await Promise.all(batch.map(async path=>{
    try{const response=await fetch(origin+path,{redirect:'follow',signal:AbortSignal.timeout(20000)});return {path,status:response.status,source:links.get(path).source,label:links.get(path).label};}
    catch(error){return {path,status:0,source:links.get(path).source,label:links.get(path).label,error:String(error)};}
  }));
  results.push(...checked);
}
const failures=results.filter(row=>row.status<200||row.status>=400);
const evidence={origin,sourceRoutes:routes.length,internalDestinations:paths.length,failures,passed:failures.length===0};
await writeFile('docs/evidence/ui/link-integrity.json',JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence));
assert.equal(failures.length,0,'all rendered internal links must resolve');
