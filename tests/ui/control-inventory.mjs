import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const origin = process.env.WEB_ORIGIN ?? "https://blind-signal.vercel.app";
const routes = JSON.parse(
  await readFile("docs/evidence/ui/accessibility.json", "utf8"),
).routes.map((row) => row.route);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const totals = { buttons: 0, links: 0, forms: 0 };
const findings = [];
try {
  for (const route of routes) {
    const response = await page.goto(origin + route, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    assert.equal(response.status(), 200, `${route} HTTP status`);
    await page.waitForTimeout(700);
    const controls = await page.evaluate(() => ({
      buttons: [...document.querySelectorAll("button")].map((element) => ({
        label: element.getAttribute("aria-label") || element.textContent?.trim(),
      })),
      links: [...document.querySelectorAll("a")].map((element) => ({
        label: element.getAttribute("aria-label") || element.textContent?.trim(),
        href: element.getAttribute("href"),
      })),
      forms: document.querySelectorAll("form").length,
    }));
    totals.buttons += controls.buttons.length;
    totals.links += controls.links.length;
    totals.forms += controls.forms;
    for (const button of controls.buttons) {
      if (!button.label) findings.push({ route, type: "unlabeled-button" });
    }
    for (const link of controls.links) {
      if (!link.label || !link.href || link.href === "#") {
        findings.push({ route, type: "empty-link", ...link });
      }
    }
  }
  const report = {
    origin,
    routes: routes.length,
    totals,
    findings,
    passed: findings.length === 0,
    limitation: "Inventory only; action handlers and wallet-gated flows require separate tests.",
  };
  await writeFile("docs/evidence/ui/control-inventory.json", JSON.stringify(report, null, 2) + "\n");
  assert.equal(findings.length, 0, "all visible controls are labeled and links have destinations");
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
