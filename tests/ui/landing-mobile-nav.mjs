import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const origin=process.env.WEB_ORIGIN??'https://blind-signal.vercel.app';
const browser=await chromium.launch({headless:true});
const results=[],errors=[];
let mobileMenuAccessibilityViolations=null;
try{
 for(const width of [320,390,768]){
  const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1});
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  const response=await page.goto(origin,{waitUntil:'networkidle',timeout:60_000});
  assert.equal(response.status(),200);
  await expect(page.getByRole('heading',{level:1,name:'Buy answers. Not data.'})).toBeVisible();
  const menu=page.getByRole('button',{name:'Open site navigation'});
  await expect(menu).toBeVisible();
  const geometry=await page.evaluate(()=>{
   const menu=document.querySelector('.public-menu-toggle'),icon=menu?.querySelector('svg'),wallet=[...document.querySelectorAll('.topbar button')].find(button=>button.textContent?.includes('Connect wallet'));
   return {menu:menu?.getBoundingClientRect().toJSON(),wallet:wallet?.getBoundingClientRect().toJSON(),iconDisplay:icon?getComputedStyle(icon).display:null,iconVisibility:icon?getComputedStyle(icon).visibility:null,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert(geometry.menu?.width>=44&&geometry.menu?.height>=44,`${width}px menu needs a 44px touch target`);
  assert.notEqual(geometry.iconDisplay,'none',`${width}px menu icon must render`);
  assert.equal(geometry.iconVisibility,'visible');
  assert(geometry.menu.right<=geometry.wallet.left,`${width}px menu and wallet must not overlap`);
  assert.equal(geometry.overflow,false);
  if(width===390)await page.screenshot({path:'docs/evidence/ui/landing-mobile-nav-390.png',animations:'disabled'});
  await menu.click();
  const nav=page.getByRole('navigation',{name:'Mobile site navigation'});
  await expect(nav).toBeVisible();
  for(const name of ['Marketplace','Developers','Live demo','Support'])await expect(nav.getByRole('link',{name:new RegExp(name)})).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded','true');
  if(width===390){
   const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
   mobileMenuAccessibilityViolations=audit.violations.map(v=>v.id);
   assert.deepEqual(mobileMenuAccessibilityViolations,[]);
   await page.screenshot({path:'docs/evidence/ui/landing-mobile-nav-open-390.png',animations:'disabled'});
  }
  await page.keyboard.press('Escape');
  await expect(nav).toHaveCount(0);
  await expect(menu).toBeFocused();
  results.push({width,status:200,menuTouchTargetPx:[geometry.menu.width,geometry.menu.height],visibleIcon:true,noOverlap:true,noOverflow:true,keyboardEscape:true});
  await context.close();
 }
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(origin,{waitUntil:'networkidle',timeout:60_000});
 await expect(page.getByRole('button',{name:'Open site navigation'})).toBeHidden();
 await expect(page.getByRole('navigation').filter({has:page.getByRole('link',{name:'Marketplace'})})).toBeVisible();
 assert.deepEqual(errors,[]);
 const evidence={observedAtUtc:new Date().toISOString(),origin,scope:'Actual rendered landing navigation; no wallet or transaction request',results,desktopNavigationVisible:true,mobileMenuAccessibilityViolations,pageErrors:errors,passed:true};
 writeFileSync('docs/evidence/ui/landing-mobile-nav-2026-12-17.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
 await page.close();
}finally{await browser.close();}
