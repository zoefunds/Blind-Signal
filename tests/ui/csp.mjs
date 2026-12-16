import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const origin = process.env.WEB_ORIGIN ?? "http://localhost:3100";
const routes = [
  "/",
  "/marketplace",
  "/marketplace/1",
  "/jobs",
  "/receipts/11",
  "/provider",
  "/provider/services/1",
  "/agents",
  "/settings",
  "/docs/api",
];
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations.push({
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
      });
    });
  });
  const nonces = new Set();
  for (const route of routes) {
    const pageErrors = [];
    page.removeAllListeners("pageerror");
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const response = await page.goto(origin + route, {
      waitUntil: "networkidle",
      timeout: 90_000,
    });
    assert.equal(response.status(), 200, `${route} HTTP status`);
    const policy = response.headers()["content-security-policy"];
    assert.ok(policy, `${route} CSP header`);
    assert.match(policy, /script-src[^;]*'strict-dynamic'/);
    assert.match(policy, /object-src 'none'/);
    assert.doesNotMatch(policy, /script-src[^;]*'unsafe-inline'/);
    assert.doesNotMatch(policy, /script-src[^;]*'unsafe-eval'/);
    const nonce = policy.match(/'nonce-([^']+)'/)?.[1];
    assert.ok(nonce, `${route} script nonce`);
    nonces.add(nonce);
    const state = await page.evaluate(() => ({
      violations: window.__cspViolations,
      scripts: [...document.scripts].filter((script) => script.nonce).length,
      overflow: document.documentElement.scrollWidth > innerWidth,
    }));
    assert.deepEqual(state.violations, [], `${route} CSP violations`);
    assert.ok(state.scripts > 0, `${route} nonced framework scripts`);
    assert.equal(state.overflow, false, `${route} mobile overflow`);
    assert.deepEqual(pageErrors, [], `${route} browser errors`);
    console.log(`${route}: PASS (${state.scripts} nonced scripts)`);
  }
  assert.equal(nonces.size, routes.length, "unique nonce per navigation");
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.id = "csp-test-button";
    button.setAttribute("onclick", "window.__cspInlineExecuted = true");
    document.body.append(button);
    button.click();
  });
  await page.waitForTimeout(100);
  const blocked = await page.evaluate(() => ({
    ran: window.__cspInlineExecuted === true,
    violations: window.__cspViolations,
  }));
  assert.equal(blocked.ran, false, "untrusted inline handler blocked");
  assert.ok(
    blocked.violations.some(
      (v) => v.directive === "script-src-attr" && v.blocked === "inline",
    ),
  );
  console.log("inline event handler: blocked");
} finally {
  await browser.close();
}
