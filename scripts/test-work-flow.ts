// Role flow e2e: ADMIN_PASSWORD=... [ADMIN_EMAIL=...] APP_URL=http://localhost:3300 npx tsx scripts/test-work-flow.ts
// Needs a running app. Creates a throwaway manager and BD user, so use a local database.
import { chromium, type Page } from "playwright";
const APP = process.env.APP_URL || "http://localhost:3300";
const shot = (p: Page, n: string) => p.screenshot({ path: `/tmp/${n}.png`, fullPage: false });
const ok = (m: string) => console.log("OK:", m);
function fail(m: string): never { console.error("FAIL:", m); process.exit(1); }
async function login(page: Page, email: string, password: string) {
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /^Sign in/ }).click();
}
async function main() {
  const b = await chromium.launch();
  const tag = Date.now().toString(36);
  const admin = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await login(admin, process.env.ADMIN_EMAIL || "admin@jobsradar.app", process.env.ADMIN_PASSWORD!);
  await admin.getByRole("button", { name: /^Admin$/ }).waitFor({ timeout: 20000 });
  ok("admin signed in, Admin tab visible");
  await admin.getByRole("button", { name: /^Admin$/ }).click();
  const secrets: Record<string, string> = {};
  for (const [name, role] of [[`Mona Manager ${tag}`, "Manager"], [`Bilal BD ${tag}`, "BD / User"]]) {
    await admin.getByLabel("Name", { exact: true }).fill(name);
    await admin.getByLabel("Email (their login)").fill(`${role === "Manager" ? "m" : "b"}${tag}@example.com`);
    await admin.locator("form select").nth(0).selectOption({ label: role });
    if (role !== "Manager") await admin.locator("form select").nth(1).selectOption({ label: `Mona Manager ${tag}` });
    const prev = (await admin.locator("code").count()) ? (await admin.locator("code").first().innerText()).trim() : "";
    await admin.getByRole("button", { name: "Add person" }).click();
    await admin.waitForFunction((p) => { const c = document.querySelector("code"); return !!c && c.textContent!.trim() !== p; }, prev);
    secrets[role] = (await admin.locator("code").first().innerText()).trim();
    ok(`created ${role} with one-time password`);
  }
  await shot(admin, "1-admin");

  // BD
  const bdCtx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  const bd = await bdCtx.newPage();
  await login(bd, `b${tag}@example.com`, secrets["BD / User"]);
  await bd.getByText("Choose your own password").waitFor({ timeout: 20000 });
  ok("BD forced to change password");
  await bd.getByLabel("One-time password").fill(secrets["BD / User"]);
  const newPw = "BdNewPass-" + tag;
  await bd.getByLabel("New password", { exact: true }).fill(newPw);
  await bd.getByLabel("Repeat new password").fill(newPw);
  await bd.getByRole("button", { name: "Change password" }).click();
  await bd.getByText("Choose your own password").waitFor({ state: "detached", timeout: 15000 });
  ok("BD set own password");
  if (await bd.getByRole("button", { name: /^Admin$/ }).count()) fail("BD sees Admin tab");
  if (await bd.getByRole("button", { name: /^Team$/ }).count()) fail("BD sees Team tab");
  ok("BD has no Admin/Team tabs");
  // add an application through pipeline
  await bd.getByRole("button", { name: /My Pipeline/ }).click();
  await bd.getByRole("button", { name: /Add/ }).first().click();
  await bd.getByLabel("Job title").fill("E2E Data Annotator");
  await bd.getByLabel("Company").fill("Acme E2E");
  await bd.getByLabel("Job link (optional)").fill("https://example.com/jobs/e2e-" + tag + "?utm_source=x");
  await bd.locator("select").first().selectOption("applied");
  await bd.getByRole("button", { name: /^(Add|Save|Track)/ }).last().click();
  await bd.getByText("E2E Data Annotator").first().waitFor({ timeout: 15000 });
  ok("BD added an applied application");
  await shot(bd, "2-bd-pipeline");
  await bd.getByRole("button", { name: /My Dashboard/ }).click();
  await bd.waitForTimeout(1500);
  await shot(bd, "3-bd-dashboard");
  await bd.getByRole("button", { name: /^Jobs/ }).click();
  await bd.waitForTimeout(1000);
  await bd.getByRole("button", { name: "I applied" }).first().click();
  await bd.getByRole("button", { name: /My Pipeline \(2\)/ }).waitFor({ timeout: 10000 });
  ok("BD applied to a scraped job from the card (pipeline now 2)");
  await shot(bd, "4-bd-jobs");

  // Manager
  const mCtx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  const mg = await mCtx.newPage();
  await login(mg, `m${tag}@example.com`, secrets["Manager"]);
  await mg.getByText("Choose your own password").waitFor({ timeout: 20000 });
  await mg.getByLabel("One-time password").fill(secrets["Manager"]);
  await mg.getByLabel("New password", { exact: true }).fill("MgNewPass-" + tag);
  await mg.getByLabel("Repeat new password").fill("MgNewPass-" + tag);
  await mg.getByRole("button", { name: "Change password" }).click();
  await mg.getByRole("button", { name: /^Team$/ }).waitFor({ timeout: 15000 });
  await mg.getByRole("button", { name: /^Team$/ }).click();
  await mg.getByText(`Bilal BD ${tag}`).first().waitFor({ timeout: 15000 });
  ok("Manager sees team member in Team tab");
  // The manager adds a second team member from the Team tab.
  const newBd = `New BD ${tag}`;
  await mg.getByLabel("Name", { exact: true }).fill(newBd);
  await mg.getByLabel("Email (their login)").fill(`n${tag}@example.com`);
  await mg.getByRole("button", { name: "Add person" }).click();
  await mg.getByText(newBd).first().waitFor({ timeout: 15000 });
  ok("Manager added a team member from the Team tab");
  await shot(mg, "5-manager-team");
  await mg.getByText(`Bilal BD ${tag}`).first().click();
  await mg.getByText("E2E Data Annotator").first().waitFor({ timeout: 10000 });
  ok("Manager opened the member's applications");
  await mg.getByText("E2E Data Annotator").first().click();
  await mg.getByPlaceholder(/comment|feedback|note/i).first().fill("Looks good, follow up Friday").catch(() => {});
  await mg.waitForTimeout(1200);
  await shot(mg, "6-manager-open");
  if (await mg.getByRole("button", { name: /^Admin$/ }).count()) fail("Manager sees Admin");
  ok("Manager has no Admin tab");
  await b.close();
  console.log("E2E DONE");
}
main().catch((e) => { console.error(e); process.exit(1); });
