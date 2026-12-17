import {writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const routes=['/','/marketplace','/marketplace/1','/jobs','/jobs/40','/receipts/40','/agents','/agents/new','/agents/2','/provider','/provider/inbox','/provider/earnings','/provider/services/new','/provider/services/1','/providers','/explorer','/docs','/docs/api','/docs/privacy','/demo','/onboarding','/profile','/settings','/notifications','/support'];
const hydrated={"/marketplace":".service-card"};
const browser=await chromium.launch({headless:true});
const checks=[];
try{
  for(const width of [320,3440]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    for(const route of routes){
      const response=await page.goto(origin+route,{waitUntil:'domcontentloaded',timeout:90000});
      await page.locator('#main-content').waitFor({state:'visible',timeout:30000});
      if(hydrated[route])await page.locator(hydrated[route]).first().waitFor({state:'visible',timeout:30000});
      if(route==='/jobs')await page.locator(width===320?'.job-card':'tbody tr').first().waitFor({state:'visible',timeout:30000});
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
      checks.push({width,route,status:response.status(),overflow});
      if(width===320&&route==='/jobs')await page.screenshot({path:'/tmp/blindsignal-jobs-320-final.png',fullPage:true});
      if(width===3440&&route==='/')await page.screenshot({path:'/tmp/blindsignal-home-3440-final.png',fullPage:true});
    }
    checks.push({width,pageErrors:errors});
    await page.close();
  }
}finally{await browser.close();}
const failures=checks.filter(row=>row.status!==undefined&&(row.status!==200||row.overflow)||row.pageErrors?.length);
const report={observedAtUtc:new Date().toISOString(),origin,viewports:[320,3440],routeCount:routes.length,checks,failures,passed:failures.length===0};
await writeFile('docs/evidence/ui/responsive-extremes-2026-12-17.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({routes:routes.length,viewports:[320,3440],failures,passed:report.passed}));
if(!report.passed)process.exitCode=1;
