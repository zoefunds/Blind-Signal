import {chromium} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch({headless:true});
const origin=process.env.WEB_ORIGIN??'http://localhost:3000';
const report=[];
for(const width of [390,768,1440]){
 const page=await browser.newPage({viewport:{width,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const route of ['/','/marketplace','/jobs','/agents','/provider','/explorer','/docs','/support','/onboarding','/settings','/notifications']){
  const response=await page.goto(origin+route,{waitUntil:'networkidle',timeout:90000});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  report.push({width,route,status:response.status(),overflow,errors:[...errors]});
  if(['/marketplace','/'].includes(route))await page.screenshot({path:`docs/evidence/ui/${route==='/'?'home':'marketplace'}-${width}.png`,fullPage:true});
 }
 await page.close();
}
await browser.close();await writeFile('docs/evidence/ui/browser-smoke.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(report.some(r=>r.status!==200||r.overflow||r.errors.length))process.exitCode=1;
