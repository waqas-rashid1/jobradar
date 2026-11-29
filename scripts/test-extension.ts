import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

/**
 * End-to-end check of the browser extension against a local fake job site and a running JobsRadar.
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... APP_URL=http://localhost:3300 npx tsx scripts/test-extension.ts
 * The fake site has: /jobs (link-less cards), /links (cards with links), and /gated, which shows a
 * check page for a few seconds the way a real board would, then the jobs once the "person" passes it.
 */
const APP_URL = process.env.APP_URL || "http://localhost:3300";
const SITE_PORT = 4555;
const GATE_MS = 7000;

const card = (id: number, title: string) =>
  `<article data-job-card-id="${id}" tabindex="0"><div><h3>${title}</h3><p>Remote role number ${id} paying $${id}0 an hour.</p></div></article>`;

const pages: Record<string, () => string> = {
  "/jobs": () =>
    `<html><head><title>Roles</title></head><body><h1>Explore roles</h1>${card(901, "Extension Test Cybersecurity Expert")}${card(902, "Extension Test Image Editing QA")}${card(903, "Extension Test Medical Reviewer")}</body></html>`,
  "/links": () =>
    `<html><body><article><h3><a href="/jobs/view/77">Extension Test Linked Analyst</a></h3><p>Acme Remote</p></article></body></html>`,
};
let firstGatedHit = 0;
function gated(): string {
  if (!firstGatedHit) firstGatedHit = Date.now();
  if (Date.now() - firstGatedHit < GATE_MS) {
    return `<html><head><title>Just a moment...</title><meta http-equiv="refresh" content="2"></head><body>Verify you are human. captcha</body></html>`;
  }
  return pages["/jobs"]();
}

function fail(message: string): never {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

async function main() {
  const server = http
    .createServer((req, res) => {
      const url = (req.url || "/").split("?")[0];
      const body = url === "/gated" ? gated() : pages[url]?.();
      res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
      res.end(body || "not found");
    })
    .listen(SITE_PORT, "127.0.0.1");

  const extensionPath = path.resolve(__dirname, "../extension");
  const context = await chromium.launchPersistentContext("", {
    headless: false,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`, "--headless=new"],
  });

  try {
    // The app needs a signed-in person now. Sign in through the API so the context holds the session cookie.
    const email = process.env.TEST_EMAIL || process.env.ADMIN_EMAIL;
    const password = process.env.TEST_PASSWORD || process.env.ADMIN_PASSWORD;
    if (!email || !password) fail("set ADMIN_EMAIL and ADMIN_PASSWORD (or TEST_EMAIL / TEST_PASSWORD) to sign in");
    const login = await context.request.post(`${APP_URL}/api/auth/login`, {
      data: { email, password },
      headers: { origin: APP_URL },
    });
    if (!login.ok()) fail(`sign in failed with status ${login.status()}`);

    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 15000 });
    const extensionId = new URL(worker.url()).host;

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.fill("#appUrl", APP_URL);
    for (const box of await popup.locator("#boards input").all()) await box.uncheck();
    await popup.fill(
      "#extra",
      [`http://127.0.0.1:${SITE_PORT}/jobs`, `http://127.0.0.1:${SITE_PORT}/links`, `http://127.0.0.1:${SITE_PORT}/gated`].join("\n")
    );
    worker.on("console", (m) => console.log("[worker]", m.text()));
    popup.on("console", (m) => console.log("[popup]", m.text()));
    popup.on("pageerror", (e) => console.log("[popup error]", e.message));
    await popup.click("#start");

    const progress = setInterval(async () => {
      try {
        const msg = await popup.locator("#message").innerText();
        const rows = await popup.locator("#progress li").allInnerTexts();
        console.log(`  ... ${msg} :: ${rows.map((r) => r.replace(/\n/g, " | ")).join(" ;; ")}`);
      } catch {
        // popup may be mid-render
      }
    }, 6000);
    await popup
      .waitForFunction(
        () => /Finished|Stopped|Could not/.test(document.getElementById("message")?.textContent || ""),
        undefined,
        { timeout: 120000 }
      )
      .finally(() => clearInterval(progress));
    const summary = await popup.locator("#message").innerText();
    const rows = await popup.locator("#progress li").allInnerTexts();
    console.log(summary);
    for (const row of rows) console.log(" -", row.replace(/\n/g, " | "));

    if (!/Finished\. 7 jobs/.test(summary)) fail(`expected 7 jobs (3 + 1 + 3), got: ${summary}`);
    if (rows.length !== 3 || rows.some((r) => !/jobs/.test(r))) fail("every page should report a job count");

    const app = context.pages().find((p) => p.url().includes("clip=ext"));
    if (!app) fail("the JobsRadar tab is missing");
    await app.waitForFunction(() => /Extension captured/.test(document.body.innerText), undefined, { timeout: 15000 });
    const text = await app.evaluate(() => document.body.innerText);
    for (const title of ["Extension Test Cybersecurity Expert", "Extension Test Linked Analyst"]) {
      if (!text.includes(title)) {
        console.log(text.slice(0, 1500));
        fail(`"${title}" did not appear in JobsRadar`);
      }
    }
    console.log("PASS: link-less cards, linked cards, and a gated page all reached JobsRadar");
  } finally {
    await context.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
