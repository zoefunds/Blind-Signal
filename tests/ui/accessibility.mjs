import {chromium} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {writeFile} from 'node:fs/promises';

const base=process.env.TEST_WEB_ORIGIN??'http://localhost:3000';
const routes=['/','/marketplace','/marketplace/1','/jobs','/jobs/10','/receipts/10','/agents','/agents/new','/agents/2','/provider','/provider/inbox','/provider/earnings','/provider/services/new','/provider/services/1','/providers','/explorer','/docs','/docs/api','/docs/privacy','/demo','/onboarding','/profile','/settings','/notifications','/support'];
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:360,height:800}});
const findings=[];
try{
  for(const route of routes){
    const page=await context.newPage();
    const response=await page.goto(base+route,{waitUntil:'networkidle',timeout:90000});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
    findings.push({route,status:response.status(),overflow,violations:result.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)}))});
    await page.close();
  }
  const page=await context.newPage();
  await page.goto(base+'/marketplace',{waitUntil:'networkidle'});
  await page.keyboard.press('Tab');
  const skipLink=await page.evaluate(()=>document.activeElement?.textContent?.trim()==='Skip to content');
  await page.keyboard.press('Tab');
  const closedDrawerSkipped=await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')==='Open navigation');
  await page.getByRole('button',{name:'Open navigation'}).click();
  const drawerFocus=await page.evaluate(()=>document.activeElement?.textContent?.trim()==='blindsignal');
  await page.keyboard.press('Shift+Tab');
  const focusWrapped=await page.evaluate(()=>document.activeElement?.textContent?.trim()==='Settings');
  await page.keyboard.press('Escape');
  const escapeRestored=await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')==='Open navigation');
  await page.close();
  const keyboard={skipLink,closedDrawerSkipped,drawerFocus,focusWrapped,escapeRestored};
  const passed=findings.every(f=>f.status===200&&!f.overflow&&f.violations.length===0)&&Object.values(keyboard).every(Boolean);
  const report={origin:base,viewport:{width:360,height:800},routes:findings,keyboard,passed};
  await writeFile('docs/evidence/ui/accessibility.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({routes:findings.length,violations:findings.filter(f=>f.violations.length),keyboard,passed}));
  if(!passed)process.exitCode=1;
}finally{await browser.close();}
